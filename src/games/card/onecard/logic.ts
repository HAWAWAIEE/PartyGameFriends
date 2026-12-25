import type { GameLogic, Random } from '../../../core/contracts/index.ts';
import { cardSign, leadFrom, RANKS, SUITS, tally, tallyView } from '../common/index.ts';
import { decide } from './bots.ts';
import { actionSchema, settingsSchema, tableSchema, type Action, type Brain, type Card, type OneCardEvent, type OneCardView, type Results, type Settings, type Table } from './contracts.ts';
import { policy } from './policy.ts';
import { OneCardRound } from './round.ts';

export interface OneCardKinds { settings: Settings; table: Table; action: Action; command: never; event: OneCardEvent; brain: Brain; view: OneCardView; results: Results; round: OneCardRound }
const between = ([a, b]: readonly [number, number], random: Random) => a + (b - a) * random();
/** 손에 든 카드는 무늬끼리, 숫자 순서로 */
const order = (c: Card) => (c[0] === 'X' ? 9 : SUITS.indexOf(c[1])) * 20 + RANKS.indexOf(c[0]) + (c[0] === 'X' ? +c[1] : 0);

export const onecard: GameLogic<OneCardKinds> = {
  id: 'onecard', v: 2, seats: policy.seats, settings: policy.settings, pace: policy.pace, sign: cardSign,
  schema: { settings: settingsSchema, action: actionSchema, table: tableSchema },
  open: () => ({ lead: null, tally: {} }),
  sit: (t, who, bot) => tally.sit(t.tally, who, bot), leave: (t, who) => tally.leave(t.tally, who),
  start(t, { seats, settings, random }) { const all = seats.map(s => s.seat); t.lead = leadFrom(all, t.lead, random); return OneCardRound.start(all, t.lead, settings, random); },
  resume: (saved, random) => OneCardRound.resume(saved, random),
  settle(t, round, dealt) { const list = round.ranking!; for (const who of dealt) tally.add(t.tally, who, list[0] === who.seat, list.at(-1) === who.seat); },
  view({ table, round, seats, me }) {
    const mine = round && me.seat !== null && round.countOf(me.seat) > 0 ? me.seat : null;
    return {
      ...round?.table ?? { top: null, suit: null, debt: 0, dir: 1, deck: 0, alone: null, more: false },
      seats: seats.map((who, i) => who && { count: round?.countOf(i) ?? 0, place: round?.placeOf(i) ?? null, bust: round?.bustOf(i) ?? false }),
      hand: mine === null ? [] : round!.handOf(mine).sort((a, b) => order(a) - order(b)), playable: mine === null ? [] : round!.playable(mine), got: mine === null ? [] : round!.gotOf(mine),
      ranking: round?.ranking ?? null, record: tallyView(table.tally, me.id),
    };
  },
  /** 1등을 많이 한 순서. 같으면 꼴찌를 적게 한 순서 */
  results(t) { const rows = tally.results(t.tally, (a, b) => b.wins / b.rounds - a.wins / a.rounds || a.losses / a.rounds - b.losses / b.rounds || b.rounds - a.rounds); return rows && { rows }; },
  brains: (levels, random) => levels.map(l => ({ wits: between(policy.brains[l].wits, random), sharp: between(policy.brains[l].sharp, random) })),
  decide: (brain, room, view, random) => decide(brain, room.me!, view, random),
  /** 누가 한 장 남으면 외친다. 자기 것이면 거의 늘, 남의 것이면 알아챘을 때만 */
  reflex(brain, room, view, random) {
    if (view.alone === null) return null; const own = view.alone === room.me; if (random() > (own ? .6 + brain.sharp * .4 : brain.sharp)) return null;
    return { afterMs: between(own ? policy.shoutMs.own : policy.shoutMs.other, random), action: { type: 'shout' } };
  },
};
