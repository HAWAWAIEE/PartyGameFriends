// 칩이 없는 게임의 전적: 몇 판을 해서 몇 번 이기고 졌는지. 사람마다 하나씩, 자리를 떠났다 와도 이어진다.
import { z } from 'zod';
import type { Bot, Level, Who } from '../../../core/contracts/index.ts';

const row = z.object({ name: z.string(), kind: z.enum(['human', 'ai']), level: z.enum(['low', 'mid', 'high']).nullable(), rounds: z.number(), wins: z.number(), losses: z.number() });
export const tallySchema = z.record(z.string(), row);
export type Tally = z.infer<typeof tallySchema>;
export interface TallyRow { name: string; kind: 'human' | 'ai'; level: Level | null; rounds: number; wins: number; losses: number }
export const tally = {
  sit(t: Tally, who: Who, bot: Bot | null) { t[who.id] ??= { name: who.name, kind: who.kind, level: bot?.level ?? null, rounds: 0, wins: 0, losses: 0 }; },
  /** 한 판도 안 한 AI는 기억할 것이 없다 */
  leave(t: Tally, who: Who) { if (who.kind === 'ai' && !t[who.id]?.rounds) delete t[who.id]; },
  add(t: Tally, who: Who, won: boolean, lost: boolean) { const x = t[who.id]; x.rounds++; if (won) x.wins++; if (lost) x.losses++; },
  /** 순위는 게임이 정한다 */
  results(t: Tally, order: (a: TallyRow, b: TallyRow) => number): TallyRow[] | null { const list = Object.values(t).filter(x => x.rounds).map(x => ({ ...x })).sort(order); return list.length ? list : null; },
};
export const tallyView = (t: Tally, id: string) => ({ rounds: t[id]?.rounds ?? 0, wins: t[id]?.wins ?? 0, losses: t[id]?.losses ?? 0 });
