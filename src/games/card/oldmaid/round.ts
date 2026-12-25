// 도둑잡기 한 판. 앞 차례 사람의 패에서 한 장씩 뽑아 짝을 버리고, 마지막에 조커를 든 사람이 진다.
import { IllegalAction, type Acted, type Random, type Round } from '../../../core/contracts/index.ts';
import { after, BLACK_JOKER, isJoker, shuffle, shuffled } from '../common/index.ts';
import type { Action, Card, OldMaidEvent, Seat } from './contracts.ts';

interface State {
  hands: { seat: Seat; cards: Card[] }[]; turn: Seat; lifted: number | null;
  places: Seat[];                                            // 패를 다 비운 순서
  last: { by: Seat; from: Seat; card: Card } | null;
}
/** 같은 숫자끼리 두 장씩 뺀다 */
function pairsIn(cards: Card[]): { keep: Card[]; pairs: Card[] } {
  const keep: Card[] = [], pairs: Card[] = [];
  for (const c of cards) { const i = isJoker(c) ? -1 : keep.findIndex(k => k[0] === c[0]); if (i < 0) keep.push(c); else pairs.push(...keep.splice(i, 1), c); }
  return { keep, pairs };
}
export class OldMaidRound implements Round<Action, OldMaidEvent> {
  #s: State; #random: Random;
  private constructor(s: State, random: Random) { this.#s = s; this.#random = random; }
  static start(seats: Seat[], lead: Seat, random: Random): { round: OldMaidRound; events: OldMaidEvent[] } {
    const deck = shuffle([...shuffled(random), BLACK_JOKER], random), hands = seats.map(seat => ({ seat, cards: [] as Card[] })), first = seats.indexOf(lead);
    deck.forEach((c, i) => hands[(first + i) % hands.length].cards.push(c));
    const events: OldMaidEvent[] = hands.map(h => { const { keep, pairs } = pairsIn(h.cards); h.cards = keep; return { type: 'opened', seat: h.seat, pairs }; });
    const round = new OldMaidRound({ hands, turn: lead, lifted: null, places: [], last: null }, random); round.#clear(events);
    if (round.#alive().length > 1 && !round.#hand(lead).length) round.#s.turn = after(round.#alive(), lead);
    return { round, events };
  }
  static resume(saved: unknown, random: Random) { return new OldMaidRound(structuredClone(saved as State), random); }
  save() { return structuredClone(this.#s); }

  #hand(seat: Seat) { return this.#s.hands.find(h => h.seat === seat)?.cards ?? []; }
  #alive() { return this.#s.hands.filter(h => h.cards.length).map(h => h.seat); }
  get over() { return this.#alive().length < 2; }
  /** 지금 뽑히는 사람: 바로 앞 차례에 있는, 패가 남은 사람 */
  get from(): Seat | null { return this.over ? null : after(this.#alive(), this.#s.turn, -1); }
  turn() { return this.over ? null : { seats: [this.#s.turn], also: [this.from!] }; }
  alive() { return this.#alive(); }

  /** 패를 비운 사람을 내보낸다 */
  #clear(events: OldMaidEvent[]) {
    const s = this.#s;
    for (const h of s.hands) if (!h.cards.length && !s.places.includes(h.seat)) { s.places.push(h.seat); events.push({ type: 'safe', seat: h.seat, place: s.places.length }); }
    if (this.over) events.push({ type: 'caught', seat: this.#alive()[0] });
  }
  act(seat: Seat, a: Action): Acted<OldMaidEvent> {
    const s = this.#s, from = this.from; if (from === null) throw new IllegalAction('over');
    if (a.type !== 'take') {
      if (seat !== from) throw new IllegalAction('not being drawn from'); const mine = this.#hand(seat);
      if (a.type === 'mix') { shuffle(mine, this.#random); s.lifted = null; return { events: [{ type: 'mixed', seat }], same: true }; }
      if (a.at !== null && a.at >= mine.length) throw new IllegalAction('no such card'); s.lifted = a.at; return { events: [], same: true };
    }
    const theirs = this.#hand(from), mine = this.#hand(seat); if (seat !== s.turn || a.at >= theirs.length) throw new IllegalAction('cannot take');
    const [card] = theirs.splice(a.at, 1), match = isJoker(card) ? -1 : mine.findIndex(c => c[0] === card[0]), events: OldMaidEvent[] = [];
    if (match >= 0) events.push({ type: 'took', seat, from, at: a.at, pair: [...mine.splice(match, 1), card] });
    else { mine.splice(Math.floor(this.#random() * (mine.length + 1)), 0, card); events.push({ type: 'took', seat, from, at: a.at, pair: null }); } // 아무 데나 꽂는다. 끝에 두면 다음 사람이 자리로 안다
    s.last = { by: seat, from, card }; s.lifted = null; this.#clear(events);
    if (!this.over) s.turn = after(this.#alive(), seat);
    return { events };
  }
  giveUp(): Action { return { type: 'take', at: Math.floor(this.#random() * this.#hand(this.from!).length) }; }

  // ---------- view가 골라 담을 것 ----------
  handOf(seat: Seat): Card[] { return [...this.#hand(seat)]; }
  countOf(seat: Seat) { return this.#hand(seat).length; }
  placeOf(seat: Seat) { const i = this.#s.places.indexOf(seat); return i < 0 ? null : i + 1; }
  get lifted() { return this.#s.lifted; }
  get last() { return this.#s.last; }
  get thief(): Seat | null { return this.over ? this.#alive()[0] : null; }
}
