// 모듈 사이로 오가는 데이터의 모양. 형식은 여기서만 정하고, 타입도 여기서 끌어낸다. 게임마다 다른 부분은 unknown으로 두고 그 게임의 schema가 검사한다.
import { z } from 'zod';
import type { RoomView } from './game.ts';
import type { LiveDown, SignDown } from './live.ts';

export * from './game.ts';
export * from './live.ts';
/** 화면과 방이 주고받는 말의 버전. 있던 모양을 바꾸면 올린다. 덧붙이기만 했으면 그대로 둔다. 서로 다른 게임 파일로 만나면 여기서 걸러진다 */
export const PROTOCOL = 2;
/** 저장본의 버전. 다르면 읽지 않고 없는 방으로 본다 */
const SAVED = 2;
/** 한 테이블의 가장 많은 자리 */
export const SEATS = 8;

const seat = z.number().int().min(0).max(SEATS - 1);
const gameId = z.string().regex(/^[a-z][a-z0-9]{1,23}$/);
const level = z.enum(['low', 'mid', 'high']);
const size = z.number().int().min(1).max(SEATS);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const name = z.string().trim().min(1).max(12);

const hostAction = z.discriminatedUnion('do', [
  z.object({ do: z.literal('setGame'), game: gameId }),                   // 모두 다음 판부터
  z.object({ do: z.literal('setSettings'), settings: z.unknown() }),      // 다음에 할 게임의 설정
  z.object({ do: z.literal('setSize'), size }),
  z.object({ do: z.literal('setLevels'), levels: z.array(level).min(1).max(3) }),
  z.object({ do: z.literal('invite'), name }),
  z.object({ do: z.literal('reissue'), member: id }),
  z.object({ do: z.literal('revoke'), member: id }),
  z.object({ do: z.literal('allowDevice'), member: id, allow: z.boolean() }),
  z.object({ do: z.literal('answer'), seat, name, allow: z.boolean() }),   // 참가하려는 새 AI에게. name은 늦은 버튼을 가려낸다
  z.object({ do: z.literal('call'), seat: seat.nullable() }),              // 탈락한 자리에 다른 사람 부르기. null이면 아무 빈자리
  z.object({ do: z.literal('end') }),
  z.object({ do: z.literal('restart') }),
]);

const clientCommand = z.discriminatedUnion('type', [
  z.object({ type: z.literal('join'), v: z.number().default(1), member: id, secret: z.string().min(16).max(128), device: z.string().min(16).max(128) }),
  /** round와 turn은 몇 번째 판의 몇 번째 차례에 누른 버튼인지. 지나간 것이면 버린다 */
  z.object({ type: z.literal('act'), round: z.number().int(), turn: z.number().int(), action: z.unknown() }),
  z.object({ type: z.literal('game'), command: z.unknown() }),             // 차례와 상관없는 그 게임만의 일
  z.object({ type: z.literal('next') }),   // 결과를 다 봤으니 다음 판
  z.object({ type: z.literal('leave') }),
  z.object({ type: z.literal('sit') }),
  z.object({ type: z.literal('host'), action: hostAction }),
]);

// ---------- 폰끼리 직접 칠 때 주고받는 말 ----------
const pass = z.object({ member: id, secret: z.string().min(16).max(128) });
const nearMessage = z.discriminatedUnion('t', [
  z.object({ t: z.literal('hello'), name, v: z.number().default(1) }),                              // 친구 -> 방장: 처음 왔어요
  z.object({ t: z.literal('seat'), pass }),                               // 방장 -> 친구: 이 초대를 쓰세요
  z.object({ t: z.literal('full') }),
  z.object({ t: z.literal('do'), raw: z.string().max(4096) }),            // 친구 -> 방장: ClientCommand 그대로
  z.object({ t: z.literal('show'), raw: z.string().max(200_000) }),       // 방장 -> 친구: ServerMessage 그대로
  z.object({ t: z.literal('line'), n: z.string().max(16), kind: z.enum(['offer', 'answer']), code: z.string().max(2000) }), // 끊겼을 때 쓸 예비 연결을 미리 맞춘다
  z.object({ t: z.literal('live'), raw: z.string().max(20_000) }),         // 빠른 통로가 없을 때의 LiveUp, LiveDown
  z.object({ t: z.literal('ping') }), z.object({ t: z.literal('pong') }),
]);

// ---------- 저장본 ----------
const bot = z.object({ id, name, level, brain: z.unknown() });
const deadline = z.object({ kind: z.enum(['bot', 'turn', 'reflex', 'deal', 'expire']), at: z.number(), round: z.number(), turn: z.number(), seat: seat.optional(), action: z.unknown().optional() });
/** 멤버 = 초대 하나 = 사람 하나. 비밀값 자체는 저장하지 않고 해시만 갖는다 */
const member = z.object({
  id, name, role: z.enum(['host', 'guest']), state: z.enum(['issued', 'claimed', 'revoked']),
  secretHash: z.string(), deviceHash: z.string().nullable(), waitingHash: z.string().nullable(),
  online: z.boolean(), seat: seat.nullable(), wantsSeat: z.boolean(), leaving: z.boolean(), away: z.boolean(), timeouts: z.number(), ready: z.boolean(),
});
const seatState = z.discriminatedUnion('kind', [z.object({ kind: z.literal('human'), member: id }), z.object({ kind: z.literal('ai'), bot })]);
const roomSnapshot = z.object({
  v: z.literal(SAVED), roomId: z.string(), phase: z.enum(['idle', 'playing', 'result', 'ended']),
  game: gameId, settings: z.unknown(), nextGame: gameId, nextSize: size, levels: z.array(level),
  /** 게임마다 다음에 쓸 설정과, 판을 넘어 이어지는 것. 다른 게임을 하고 돌아와도 남아 있다 */
  tables: z.record(gameId, z.object({ v: z.number(), settings: z.unknown(), table: z.unknown() })),
  round: z.number(), turn: z.number(), seats: z.array(seatState.nullable()).min(1).max(SEATS),
  /** 진행 중이거나 결과를 보는 중인 판. 비밀이 다 들어 있다. host 밖으로 나가지 않는다 */
  play: z.object({ data: z.unknown() }).nullable(), dealt: z.array(seat), log: z.array(z.unknown()),
  deadlines: z.array(deadline), members: z.array(member),
  /** 탈락한 자리에 앉으려는 AI. asking은 방장의 답을 기다리고, coming은 판이 끝나면 앉는다 */
  knocks: z.array(z.object({ seat, bot, state: z.enum(['asking', 'coming']) })),
  usedNames: z.array(z.string()), endRequested: z.boolean(),
});

export type HostAction = z.infer<typeof hostAction>;
export type ClientCommand = z.infer<typeof clientCommand>;
export type Deadline = z.infer<typeof deadline>;
export type Member = z.infer<typeof member>;
export type SeatState = z.infer<typeof seatState>;
export type RoomSnapshot = z.infer<typeof roomSnapshot>;

export interface MemberView { id: string; name: string; role: 'host' | 'guest'; ready: boolean; seated: boolean; out: boolean }
export interface HostPanel {
  asking: { seat: number; name: string }[];          // 참가하려고 기다리는 AI
  levels: RoomSnapshot['levels'];
  invites: { id: string; name: string; state: Member['state']; online: boolean; waitingDevice: boolean; seated: boolean }[];
}
export interface GameResult { game: string; v: number; outcome: unknown }

export type ErrorCode = 'BAD_MESSAGE' | 'NOT_JOINED' | 'BAD_INVITE' | 'NOT_ALLOWED' | 'LATE' | 'BAD_ACTION' | 'FULL' | 'NO_ROOM' | 'BAD_KEY' | 'OLD_APP';
export type CloseReason = 'revoked' | 'otherDevice' | 'denied' | 'expired' | 'busy';
/** 방을 만들 수 있는지: 암호가 필요함, 내 PC에서만 열어 둠, 암호를 아직 안 정해서 닫힘 */
export type RoomDoor = 'key' | 'open' | 'closed';
/** view의 room은 어떤 게임이든 같은 모양이고, view는 그 게임이 정한 모양이다 */
export type ServerMessage =
  | { type: 'view'; now: number; room: RoomView; view: unknown; member: MemberView; host: HostPanel | null; results: GameResult[] | null }
  | { type: 'waitingDevice' }
  | { type: 'invited'; member: string; name: string; secret: string }
  | { type: 'error'; code: ErrorCode }
  | LiveDown | SignDown
  | { type: 'closed'; reason: CloseReason };

export type Pass = z.infer<typeof pass>;
export type NearMessage = z.infer<typeof nearMessage>;
export type Parsed<T> = { ok: true; value: T } | { ok: false };

export function parseCommand(raw: string): Parsed<ClientCommand> {
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return { ok: false }; }
  const r = clientCommand.safeParse(data);
  return r.success ? { ok: true, value: r.data } : { ok: false };
}
export function parseNear(raw: string): NearMessage | null { try { return nearMessage.safeParse(JSON.parse(raw)).data ?? null; } catch { return null; } }
/** 다른 버전이 남긴 저장본이면 null. 같은 버전인데 어긋나면 고장이라, 조용히 넘기지 않고 멈춘다 */
export const parseSnapshot = (data: unknown): RoomSnapshot | null => (data as { v?: unknown } | null)?.v === SAVED ? roomSnapshot.parse(data) : null;
export const createRoomRequest = z.object({ name, game: gameId, settings: z.unknown(), size, levels: z.array(level).min(1).max(3), key: z.string().max(200).optional() });
export interface RoomSetup { name: string; game: string; settings: unknown; size: number; levels: RoomSnapshot['levels'] }
