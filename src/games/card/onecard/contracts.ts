// 원카드가 주고받는 데이터의 모양
import { z } from 'zod';
import type { Seat } from '../../../core/contracts/index.ts';
import { tallySchema, type Card, type TallyRow } from '../common/index.ts';

export type { Card, Seat };
export type Suit = 's' | 'h' | 'd' | 'c';
/** 동네마다 다른 규칙은 모두 설정이다 */
export const settingsSchema = z.object({
  hand: z.union([z.literal(5), z.literal(7)]),     // 처음 받는 장수
  joker: z.boolean(),
  shout: z.boolean(),                              // 한 장 남으면 원카드 외치기
  many: z.boolean(),                               // 한 장 낸 뒤 같은 숫자를 이어서 내기
  shield: z.boolean(),                             // 같은 무늬 3으로 공격 막기
  bust: z.union([z.literal(0), z.literal(15), z.literal(20)]),   // 이만큼 넘게 들면 탈락. 0이면 없음
  finish: z.enum(['first', 'last']),               // 한 명이 끝내면 끝 / 꼴찌가 나올 때까지
});
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('play'), card: z.string().regex(/^([2-9TJQKA][shdc]|X[12])$/), suit: z.enum(['s', 'h', 'd', 'c']).optional() }),   // suit는 7로 바꿀 무늬
  z.object({ type: z.literal('stop') }),           // 이어서 낼 수 있어도 그만 내고 차례를 넘긴다
  z.object({ type: z.literal('draw') }),
  z.object({ type: z.literal('shout') }),
]);
const seat = z.number().int().min(0).max(7);
export const tableSchema = z.object({ lead: seat.nullable(), tally: tallySchema });

export type Settings = z.infer<typeof settingsSchema>;
export type Action = z.infer<typeof actionSchema>;
/** wits: 카드를 따져 내는 정도 / sharp: 원카드를 알아채는 정도 */
export interface Brain { wits: number; sharp: number }
export type Table = z.infer<typeof tableSchema>;
export type OneCardEvent =
  | { type: 'opened'; card: Card }
  | { type: 'played'; seat: Seat; card: Card; suit: Suit | null }      // suit는 7로 바꾼 무늬
  | { type: 'drew'; seat: Seat; count: number; attack: boolean }
  | { type: 'shouted'; seat: Seat }
  | { type: 'caught'; seat: Seat; by: Seat }
  | { type: 'finished'; seat: Seat; place: number }
  | { type: 'busted'; seat: Seat };
export interface OneCardView {
  top: Card | null; suit: Suit | null; debt: number; dir: 1 | -1; deck: number;
  seats: ({ count: number; place: number | null; bust: boolean } | null)[];
  hand: Card[]; playable: Card[]; got: Card[];     // got은 방금 내가 받은 카드
  more: boolean;                                   // 지금 차례인 사람이 같은 숫자를 이어 내는 중
  alone: Seat | null;                              // 한 장 남았는데 아직 아무도 외치지 않은 사람
  ranking: Seat[] | null;                          // 끝난 뒤에만. 앞이 1등
  record: { rounds: number; wins: number; losses: number };
}
export interface Results { rows: TallyRow[] }
