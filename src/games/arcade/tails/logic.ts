import { liveParts, type GameLogic, type LiveRound, type Random } from '../../../core/contracts/index.ts';
import { z } from 'zod';
import { inputSchema, settingsSchema, tableSchema, type Brain, type Input, type Outcome, type Results, type Settings, type Table, type TailsView } from './contracts.ts';
import { policy } from './policy.ts';
import { World } from './world.ts';

export interface TailsKinds { settings: Settings; table: Table; action: never; command: never; event: never; brain: Brain; view: TailsView; results: Results; round: LiveRound<Outcome> }
const between = ([a, b]: readonly [number, number], random: Random) => a + (b - a) * random();
const nobody = { rounds: 0, wins: 0, catches: 0, best: 0 };

export const tails: GameLogic<TailsKinds> = {
  ...liveParts, id: 'tails', v: 2, seats: policy.seats, settings: policy.settings, pace: { resultMs: policy.resultMs },
  schema: { settings: settingsSchema, action: z.never(), table: tableSchema },
  live: { hz: policy.hz, input: inputSchema, begin: ({ seats, settings, random }) => new World(seats.map(s => ({ seat: s.seat, brain: s.bot?.brain as Brain ?? null })), settings, random) } satisfies GameLogic<TailsKinds>['live'] & { input: z.ZodType<Input> },
  open: () => ({ tally: {} }),
  sit({ tally }, who, bot) { tally[who.id] ??= { name: who.name, kind: who.kind, level: bot?.level ?? null, ...nobody }; },
  leave({ tally }, who) { if (who.kind === 'ai' && !tally[who.id]?.rounds) delete tally[who.id]; },
  settle({ tally }, round, dealt) {
    for (const r of round.outcome!.rows) { const x = tally[dealt.find(w => w.seat === r.seat)!.id]; x.rounds++; if (r.place === 1) x.wins++; x.catches += r.catches; if (round.outcome!.mode === 'score') x.best = Math.max(x.best, r.score); }
  },
  view({ table, round, me }) { const x = table.tally[me.id] ?? nobody; return { scores: round?.outcome?.rows ?? null, record: { rounds: x.rounds, wins: x.wins, catches: x.catches, best: x.best } }; },
  /** 1등을 자주 한 순서. 같으면 많이 잡은 순서 */
  results({ tally }) { const rows = Object.values(tally).filter(x => x.rounds).map(x => ({ ...x })).sort((a, b) => b.wins / b.rounds - a.wins / a.rounds || b.catches / b.rounds - a.catches / a.rounds || b.best - a.best); return rows.length ? { rows } : null; },
  brains: (levels, random) => levels.map(l => { const b = policy.brains[l]; return { care: between(b.care, random), hunt: between(b.hunt, random), slip: between(b.slip, random) }; }),
};
