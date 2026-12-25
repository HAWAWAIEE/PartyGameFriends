// 포커를 게임 규격에 끼우는 곳. 규칙은 rules, AI의 판단은 bots, 화면에 담을 것은 view가 맡고, 여기서는 칩과 버튼만 다룬다.
import type { GameLogic, Round, Seat } from '../../../core/contracts/index.ts';
import { brains, decide } from './bots/index.ts';
import { actionSchema, commandSchema, merge, settingsSchema, tableSchema, type Action, type Brain, type Command, type HandSnapshot, type PokerEvent, type PokerView, type Results, type Settings, type Table } from './contracts.ts';
import { policy } from './policy.ts';
import { resumeHand, startHand, type Hand } from './rules/index.ts';
import { netOf, viewFor } from './view.ts';

export interface PokerKinds { settings: Settings; table: Table; action: Action; command: Command; event: PokerEvent; brain: Brain; view: PokerView; results: Results; round: PokerRound }

class PokerRound implements Round<Action, PokerEvent> {
  readonly hand: Hand;
  constructor(hand: Hand) { this.hand = hand; }
  turn() { const { turn } = this.hand.public(); return turn === null ? null : { seats: [turn] }; }
  alive() { return [...this.hand.public().players].flatMap(([seat, p]) => p.status === 'folded' ? [] : [seat]); }
  act(seat: Seat, action: Action) { return { events: this.hand.act(seat, action) }; }
  giveUp(): Action { const L = this.hand.legal()!; return L.discard !== null ? { type: 'discard', cards: [] } : L.check ? { type: 'check' } : { type: 'fold' }; }
  save() { return this.hand.save(); }
}

export const poker: GameLogic<PokerKinds> = {
  id: 'poker', v: 1, seats: policy.table.seats, settings: policy.table.settings,
  schema: { settings: settingsSchema, action: actionSchema, table: tableSchema, command: commandSchema },

  open: () => ({ button: null, players: {} }),
  sit(t, who, bot, { buyIn }) {
    const p = t.players[who.id] ??= { name: who.name, kind: who.kind, level: bot?.level ?? null, brain: bot?.brain ?? null, stack: 0, boughtIn: 0, cashedOut: 0, hands: 0 };
    p.stack += buyIn; p.boughtIn += buyIn;
  },
  leave(t, who) { const p = t.players[who.id]; p.cashedOut += p.stack; p.stack = 0; if (who.kind === 'ai' && !p.hands) delete t.players[who.id]; },
  out: (t, who) => t.players[who.id].stack === 0,
  command(t, who, _, { buyIn }) { const p = t.players[who.id]; if (p.stack > 0) return false; p.stack += buyIn; p.boughtIn += buyIn; return true; },
  seatGone(t, seat, size) { if (t.button !== null && t.button >= seat) t.button = (t.button - 1 + size) % size; },

  start(t, { no, seats, size, settings: { variant, small, big }, random }) {
    const from = t.button ?? Math.floor(random() * size); t.button = Array.from({ length: size }, (_, i) => (from + 1 + i) % size).find(x => seats.some(s => s.seat === x))!;
    const { hand, events } = startHand(variant, { seats: seats.map(s => ({ seat: s.seat, stack: t.players[s.id].stack })), button: t.button, blinds: { small, big }, maxDiscard: policy.table.maxDiscard, showLosers: policy.table.showLosers, random });
    return { round: new PokerRound(hand), events: [{ type: 'handStarted', handNo: no, game: variant, button: t.button }, ...events] };
  },
  resume: (saved, random) => new PokerRound(resumeHand(saved as HandSnapshot, random)),
  settle(t, { hand }, dealt) { const { players } = hand.public(); for (const who of dealt) { const p = t.players[who.id]; p.stack = players.get(who.seat)!.stack; p.hands++; } },

  view: viewFor,
  results(t) {
    const standings = Object.entries(t.players).filter(([, p]) => p.hands).map(([id, p]) => ({ name: p.name, kind: p.kind, net: netOf(t, id), hands: p.hands, level: p.level, brain: p.brain })).sort((a, b) => b.net - a.net);
    return standings.length ? { standings } : null;
  },
  brains, decide: (brain, room, view, random) => decide(brain, merge(room, view), random),
};
