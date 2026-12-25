import type { GameLogic, Random } from '../../../core/contracts/index.ts';
import { cardSign, isJoker, leadFrom, tally, tallyView } from '../common/index.ts';
import { actionSchema, settingsSchema, tableSchema, type Action, type Brain, type OldMaidEvent, type OldMaidView, type Results, type Settings, type Table } from './contracts.ts';
import { policy } from './policy.ts';
import { OldMaidRound } from './round.ts';

export interface OldMaidKinds { settings: Settings; table: Table; action: Action; command: never; event: OldMaidEvent; brain: Brain; view: OldMaidView; results: Results; round: OldMaidRound }
const between = ([a, b]: readonly [number, number], random: Random) => a + (b - a) * random();

export const oldmaid: GameLogic<OldMaidKinds> = {
  id: 'oldmaid', v: 2, seats: policy.seats, settings: {}, pace: policy.pace, sign: cardSign,
  schema: { settings: settingsSchema, action: actionSchema, table: tableSchema },
  open: () => ({ lead: null, tally: {} }),
  sit: (t, who, bot) => tally.sit(t.tally, who, bot), leave: (t, who) => tally.leave(t.tally, who),
  start(t, { seats, random }) { const all = seats.map(s => s.seat); t.lead = leadFrom(all, t.lead, random); return OldMaidRound.start(all, t.lead, random); },
  resume: (saved, random) => OldMaidRound.resume(saved, random),
  settle(t, round, dealt) { for (const who of dealt) tally.add(t.tally, who, round.placeOf(who.seat) === 1, round.thief === who.seat); },
  view({ table, round, seats, me }) {
    const last = round?.last ?? null, mine = me.seat !== null;
    return {
      seats: seats.map((who, i) => who && { count: round?.countOf(i) ?? 0, place: round?.placeOf(i) ?? null }), from: round?.from ?? null, lifted: round?.lifted ?? null,
      hand: round && mine ? round.handOf(me.seat!) : [], got: last && mine && last.by === me.seat ? last.card : null, gave: last && mine && last.from === me.seat ? last.card : null,
      thief: round?.thief ?? null, record: tallyView(table.tally, me.id),
    };
  },
  /** 도둑을 적게 한 순서. 같으면 1등을 많이 한 순서 */
  results(t) { const rows = tally.results(t.tally, (a, b) => a.losses / a.rounds - b.losses / b.rounds || b.wins / b.rounds - a.wins / a.rounds || b.rounds - a.rounds); return rows && { rows }; },
  brains: (levels, random) => levels.map(l => ({ bait: between(policy.brains[l].bait, random), tease: between(policy.brains[l].tease, random) })),
  decide(brain, _, view, random) {
    const n = view.seats[view.from!]!.count, up = view.lifted; if (up === null || n < 2) return { type: 'take', at: Math.floor(random() * n) };
    if (random() < brain.bait) return { type: 'take', at: up }; const at = Math.floor(random() * (n - 1)); return { type: 'take', at: at >= up ? at + 1 : at };
  },
  /** 뽑히는 AI가 카드 한 장을 슬쩍 올려 본다 */
  reflex(brain, _, view, random) {
    if (view.hand.length < 2 || random() > brain.tease) return null;
    const joker = view.hand.findIndex(isJoker), at = joker >= 0 && random() < policy.teaseJoker ? joker : Math.floor(random() * view.hand.length); return { afterMs: between(policy.teaseMs, random), action: { type: 'lift', at } };
  },
};
