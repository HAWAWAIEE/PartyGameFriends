// 도둑잡기가 주고받는 데이터의 모양
import { z } from 'zod';
import type { Seat } from '../../../core/contracts/index.ts';
import { tallySchema, type Card, type TallyRow } from '../common/index.ts';

export type { Card, Seat };
const at = z.number().int().min(0).max(53);
export const settingsSchema = z.object({});
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('take'), at }),                    // 앞사람 패의 몇 번째 카드를 뽑는다
  z.object({ type: z.literal('lift'), at: at.nullable() }),     // 뽑히는 쪽: 카드 한 장을 슬쩍 올려 둔다
  z.object({ type: z.literal('mix') }),                         // 뽑히는 쪽: 패를 섞는다
]);
/** take: 올려 둔 카드에 손이 가는 정도 / tease: 뽑힐 때 한 장 올려 보는 정도 */
const brain = z.object({ bait: z.number(), tease: z.number() });
const seat = z.number().int().min(0).max(7);
export const tableSchema = z.object({ lead: seat.nullable(), tally: tallySchema });

export type Settings = z.infer<typeof settingsSchema>;
export type Action = z.infer<typeof actionSchema>;
export type Brain = z.infer<typeof brain>;
export type Table = z.infer<typeof tableSchema>;
/** 누구나 봐도 되는 일. 짝이 맞아 버린 카드는 공개되고, 짝이 안 맞은 카드는 뽑은 사람과 뽑힌 사람만 안다 */
export type OldMaidEvent =
  | { type: 'opened'; seat: Seat; pairs: Card[] }
  | { type: 'took'; seat: Seat; from: Seat; at: number; pair: Card[] | null }
  | { type: 'mixed'; seat: Seat }
  | { type: 'safe'; seat: Seat; place: number }
  | { type: 'caught'; seat: Seat };
export interface OldMaidView {
  seats: ({ count: number; place: number | null } | null)[];
  /** 지금 뽑히는 사람과, 그 사람이 올려 둔 카드의 위치 */
  from: Seat | null; lifted: number | null;
  hand: Card[];
  /** 방금 내가 뽑은 카드나 뽑힌 카드. 둘만 안다 */
  got: Card | null; gave: Card | null;
  /** 판이 끝난 뒤에만: 조커를 들고 남은 사람 */
  thief: Seat | null;
  record: { rounds: number; wins: number; losses: number };
}
export interface Results { rows: TallyRow[] }
