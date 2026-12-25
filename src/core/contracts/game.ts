// 게임 모듈이 지킬 규격. 코어는 이 모양만 알고, 어떤 게임이 있는지는 모른다.
import type { z } from 'zod';
import type { LiveGame } from './live.ts';

export type Seat = number;
/** 0 이상 1 미만의 난수 */
export type Random = () => number;
export type Level = 'low' | 'mid' | 'high';
/** 자리에 앉은 한 명. 사람이면 id가 초대 번호라서, 나갔다 와도 같다 */
export interface Who { seat: Seat; id: string; name: string; kind: 'human' | 'ai' }
/** 방이 만들어 앉히는 AI. brain은 게임만 아는 실력과 성향이다 */
export interface Bot<B = unknown> { id: string; name: string; level: Level; brain: B }

export class IllegalAction extends Error {}

/** 지금 누구를 기다리는지. 한 명이면 차례제, 여럿이면 동시에 고르는 게임이다 */
export interface Turn {
  seats: Seat[];
  /** 기다리지는 않지만 지금 무언가 해도 되는 자리. 끼어들기나 외치기 */
  also?: Seat[];
  /** 있으면 혼자여도 이만큼 뒤에 끝낸다. 시간을 정해 두고 겨루는 게임 */
  limitMs?: number;
  /** 실시간으로 움직이는 중. 방은 재촉하지 않고 결과를 기다린다 */
  live?: true;
  /** AI가 생각하는 시간을 바꾸고 싶을 때 */
  think?: readonly [min: number, max: number];
}
export interface Acted<E> {
  /** 누구나 봐도 되는 일. 방이 기록에 쌓아 모두에게 보낸다 */
  events: E[];
  /** 단계가 넘어가지 않았다. 차례 번호와 제한 시간을 그대로 둔다. 동시에 고르는 중이거나 끼어들었을 때 */
  same?: boolean;
}
/** 진행 중인 한 판. 안쪽 상태는 save로만 나간다 */
export interface Round<A = unknown, E = unknown> {
  /** 끝났으면 null */
  turn(): Turn | null;
  /** 아직 겨루는 중인 자리. 사람이 하나도 없으면 방이 빠르게 넘긴다 */
  alive(): Seat[];
  /** 규칙에 어긋나면 IllegalAction을 던지고 아무것도 바꾸지 않는다 */
  act(seat: Seat, action: A): Acted<E>;
  /** 시간이 다 됐거나 나간 사람 대신 할 행동. 언제나 규칙에 맞아야 한다 */
  giveUp(seat: Seat): A;
  /** JSON으로 바꿔도 그대로인 값 */
  save(): unknown;
  /** 실시간 게임의 결과를 받는다 */
  finish?(outcome: unknown): void;
}

/** 게임마다 다른 타입의 묶음 */
export interface Kinds { settings: object; table: object; action: object; command: object; event: object; brain: object; view: object; results: object; round: Round }
export interface StartOptions<S> { no: number; seats: Who[]; size: number; settings: S; random: Random }
/** 화면 하나를 만들 때 볼 수 있는 것. 비밀이 다 들어 있으니, view는 보여도 되는 것만 골라 담는다 */
export interface Seen<K extends Kinds> {
  table: K['table']; round: K['round'] | null; settings: K['settings']; seats: (Who | null)[]; dealt: Seat[]; playing: boolean;
  me: { id: string; seat: Seat | null };
  /** 사람에게 보낼 화면인지. AI에게는 필요 없는 도움말 계산을 건너뛸 때 쓴다 */
  person: boolean;
}

/**
 * 게임의 규칙 쪽. 서버와 방장 폰에서 돈다. 바깥 세계(시계, 저장, 통신)를 부르지 않는다.
 * table은 판을 넘어 이어지는 것(칩, 전적), round는 한 판이다. table을 받는 함수는 받은 것을 고쳐도 된다. 방이 복사해서 준다.
 */
export interface GameLogic<K extends Kinds = any> {
  readonly id: string;
  /** 저장본이나 메시지의 모양을 바꾸면 올린다 */
  readonly v: number;
  readonly seats: { min: number; max: number; usual: number };
  readonly settings: K['settings'];                       // 처음 값
  readonly schema: { settings: z.ZodType<K['settings']>; action: z.ZodType<K['action']>; table: z.ZodType<K['table']>; command?: z.ZodType<K['command']> };
  /** 있으면 실시간 게임이다. 방장 기기에서 돌기 때문에 혼자 할 때와 같은 와이파이에서만 할 수 있다 */
  readonly live?: LiveGame<K['settings']>;
  /** 있으면 손짓을 주고받는다. 보여 주기만 하는 것이라 판에는 아무 영향이 없다. 모양은 여기서 검사하니, 숨길 것이 새지 않게 좁게 적는다 */
  readonly sign?: z.ZodType;
  readonly pace?: { turnMs?: number; resultMs?: number; think?: readonly [min: number, max: number] };

  // ---------- 판 사이 ----------
  open(): K['table'];
  sit(table: K['table'], who: Who, bot: Bot<K['brain']> | null, settings: K['settings']): void;
  leave(table: K['table'], who: Who): void;
  /** 이대로는 다음 판을 못 하는 사람. AI면 방장에게 새 사람을 받을지 묻는다 */
  out?(table: K['table'], who: Who): boolean;
  /** 판이 돌지 않을 때 자기 것에 하는 일. 안 되면 false */
  command?(table: K['table'], who: Who, command: K['command'], settings: K['settings']): boolean;
  /** 자리 하나가 사라져 뒤 번호가 하나씩 당겨진다. size는 줄어든 뒤의 자리 수 */
  seatGone?(table: K['table'], seat: Seat, size: number): void;

  // ---------- 한 판 ----------
  start(table: K['table'], o: StartOptions<K['settings']>): { round: K['round']; events: K['event'][] };
  resume(saved: unknown, random: Random): K['round'];
  settle(table: K['table'], round: K['round'], dealt: Who[]): void;

  // ---------- 보여 주기 ----------
  view(o: Seen<K>): K['view'];
  /** 끝낸 뒤 모두에게 공개할 결과. 한 판도 안 했으면 null */
  results(table: K['table']): K['results'] | null;

  // ---------- AI: 사람과 똑같은 화면만 받는다 ----------
  brains(levels: Level[], random: Random): K['brain'][];
  decide(brain: K['brain'], room: RoomView, view: K['view'], random: Random): K['action'];
  /** 자기 차례가 아닐 때 끼어들지. 새 단계가 될 때마다 also에 든 AI에게 묻는다 */
  reflex?(brain: K['brain'], room: RoomView, view: K['view'], random: Random): { afterMs: number; action: K['action'] } | null;
}
export type Games = readonly GameLogic[];

// ---------- 어떤 게임이든 똑같은 화면 정보 ----------
export type Phase = 'idle' | 'playing' | 'result' | 'ended';
export interface SeatInfo {
  seat: Seat; name: string; kind: 'human' | 'ai'; offline: boolean; away: boolean;
  /** 이대로는 다음 판을 못 함. next는 이 자리에 곧 앉을 사람 */
  out: boolean; next: string | null;
}
export interface RoomView {
  phase: Phase; round: number;
  game: { id: string; v: number }; settings: unknown;
  next: { game: string; settings: unknown; size: number };
  /** limit는 이 차례에 주는 시간 전부(ms). 남은 시간 막대를 가득 찬 데서 시작하려고 쓴다 */
  turn: { seats: Seat[]; also: Seat[]; no: number; deadline: number | null; limit: number; live: boolean } | null;
  seats: (SeatInfo | null)[]; dealt: Seat[]; me: Seat | null;
  log: unknown[];
}
