// 포커가 주고받는 데이터의 모양
import { z } from 'zod';
import type { Level, Phase, Random, RoomView, Seat, SeatInfo } from '../../../core/contracts/index.ts';
import type { Card } from '../common/index.ts';

export type { Card, Level, Random, Seat };
const chips = z.number().int().min(0);
const variant = z.enum(['holdem', 'draw']);
const seat = z.number().int().min(0).max(7);

/** 종목과 판돈. 블라인드와, 새로 앉거나 다시 바이인할 때 받는 칩. 적어도 다섯 판은 버틸 만큼은 받는다 */
export const settingsSchema = z.object({ variant, small: z.number().int().min(1).max(100_000), big: z.number().int().min(1).max(200_000), buyIn: z.number().int().max(10_000_000) })
  .refine(s => s.big >= s.small && s.buyIn >= s.big * 5);
/** raiseTo의 amount는 더 얹는 양이 아니라 이번 베팅의 총액이다 */
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('fold') }),
  z.object({ type: z.literal('check') }),
  z.object({ type: z.literal('call') }),
  z.object({ type: z.literal('raiseTo'), amount: chips }),
  z.object({ type: z.literal('discard'), cards: z.array(z.number().int().min(0).max(4)).max(5) }),
]);
export const commandSchema = z.object({ type: z.literal('rebuy') });
const brain = z.object({
  skill: z.object({ noise: z.number(), read: z.number(), odds: z.number(), position: z.number(), mistake: z.number() }),
  style: z.object({ loose: z.number(), aggr: z.number(), bluff: z.number(), size: z.number() }),
});
/** 한 사람의 칩. 나갔다 다시 앉아도 손익이 이어진다 */
const ledger = z.object({ name: z.string(), kind: z.enum(['human', 'ai']), level: z.enum(['low', 'mid', 'high']).nullable(), brain: brain.nullable(), stack: chips, boughtIn: chips, cashedOut: chips, hands: z.number() });
export const tableSchema = z.object({ button: seat.nullable(), players: z.record(z.string(), ledger) });

export type Settings = z.infer<typeof settingsSchema>;
export type Game = Settings['variant'];
export type Action = z.infer<typeof actionSchema>;
export type Command = z.infer<typeof commandSchema>;
export type Brain = z.infer<typeof brain>;
export type Table = z.infer<typeof tableSchema>;
export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'predraw' | 'draw' | 'postdraw' | 'showdown';
/** 누구나 봐도 되는 일만 담는다. 버린 카드의 위치도 비밀이라 discard는 drew(장수)로 남긴다 */
export type PokerEvent =
  | { type: 'handStarted'; handNo: number; game: Game; button: Seat }
  | { type: 'blind'; seat: Seat; put: number }
  | { type: 'acted'; seat: Seat; street: Street; move: 'fold' | 'check' | 'call' | 'bet' | 'raise'; put: number; total: number; allIn: boolean }
  | { type: 'drew'; seat: Seat; count: number }
  | { type: 'streetOpened'; street: Street; board: Card[] }
  | { type: 'refund'; seat: Seat; amount: number }
  | { type: 'potWon'; seat: Seat; amount: number; rank: string | null };
export interface HandSnapshot { game: Game; data: unknown }

export interface LegalActions {
  check: boolean;
  call: number;                                   // 0이면 콜할 것이 없음
  raise: { min: number; max: number } | null;     // 총액 기준
  discard: number | null;                         // 바꿀 수 있는 최대 장수. 교환 차례가 아니면 null
}

// ---------- 플레이어가 보는 화면 ----------
export interface PokerSeat {
  stack: number; bet: number; status: 'active' | 'folded' | 'allIn' | 'waiting';
  cardCount: number; drawn: number | null;
  cards: Card[] | null;                           // 쇼다운에서 공개된 것만
  rank: string | null; won: number;
  madeOf: number[]; boardMadeOf: number[];        // 공개된 패에서 족보를 이룬 카드의 위치
}
export type HandKind = 'high' | 'pair' | 'twoPair' | 'trips' | 'straight' | 'flush' | 'full' | 'quads' | 'straightFlush' | 'royal';
/** 아직 안 됐지만 될 수 있는 족보. have는 이미 보이는 카드, need는 더 필요한 장수 */
export interface NearKind { kind: HandKind; chance: number; have: Card[]; need: number }
/** 방이 보내는 것 */
export interface PokerView {
  game: Game; blinds: { small: number; big: number }; street: Street; board: Card[]; pot: number; button: Seat | null;
  seats: (PokerSeat | null)[];
  me: {
    cards: Card[]; rank: string | null; kind: HandKind | null; madeOf: number[]; boardMadeOf: number[];
    near: NearKind[];                             // 도움말용. 사람에게 보낼 때만 채운다
  } | null;
  legal: LegalActions | null;
  net: number;                                    // 보는 사람의 손익
}
export interface Standing { name: string; kind: 'human' | 'ai'; net: number; hands: number; level: Level | null; brain: Brain | null }
export interface Results { standings: Standing[] }

/** 방의 정보와 포커의 정보를 합친 모양. AI와 테이블 화면이 이것 하나만 본다 */
export type SeatView = SeatInfo & PokerSeat & { bust: boolean };
export interface PlayerView extends Omit<PokerView, 'seats' | 'me'> {
  phase: Phase; handNo: number; next: Settings;
  turn: { seat: Seat; no: number; deadline: number | null } | null;
  seats: (SeatView | null)[]; me: (NonNullable<PokerView['me']> & { seat: Seat }) | null;
  log: PokerEvent[];
}
export function merge(room: RoomView, view: PokerView): PlayerView {
  return {
    ...view, phase: room.phase, handNo: room.round, next: (room.next.game === room.game.id ? room.next.settings : room.settings) as Settings,
    turn: room.turn && { seat: room.turn.seats[0], no: room.turn.no, deadline: room.turn.deadline },
    seats: room.seats.map((s, i) => s && { ...s, ...view.seats[i]!, bust: s.out }), me: view.me && room.me !== null ? { ...view.me, seat: room.me } : null,
    log: room.log as PokerEvent[],
  };
}
