// 원카드 한 판. 같은 무늬나 같은 숫자를 내고, 먼저 손을 비우면 이긴다.
import { IllegalAction, type Acted, type Random, type Round } from '../../../core/contracts/index.ts';
import { after, BLACK_JOKER, COLOR_JOKER, isJoker, shuffle, shuffled } from '../common/index.ts';
import type { Action, Card, OneCardEvent, Seat, Settings, Suit } from './contracts.ts';
import { policy } from './policy.ts';

interface State {
  rules: Settings; hands: { seat: Seat; cards: Card[] }[]; deck: Card[]; pile: Card[];   // 두 더미 모두 끝이 맨 위
  suit: Suit | null;                      // 지금 따라야 할 무늬. 조커 위에는 아무 카드나 낼 수 있어서 null
  chosen: boolean;                        // 7로 바꾼 무늬인지
  dir: 1 | -1; turn: Seat; debt: number;  // debt는 쌓인 공격 장수
  alone: Seat | null; places: Seat[]; busts: Seat[]; got: { seat: Seat; cards: Card[] } | null;
  run: number;                            // 이번 차례에 이어서 낸 장수. 0이면 이어 내는 중이 아니다
  stuck: number;                          // 더미가 비어 한 장도 못 받은 차례가 이어진 수
}
export const attackOf = (c: Card): number => policy.attack[c] ?? policy.attack[c[0]] ?? 0;
/** 이 카드를 지금 낼 수 있는지 */
export function fits(c: Card, top: Card, suit: Suit | null, debt: number, shield: boolean): boolean {
  if (!debt) return isJoker(c) || suit === null || c[1] === suit || c[0] === top[0];
  if (isJoker(c)) return true;                                                  // 조커는 어떤 공격이든 받아 넘긴다
  if (isJoker(top)) return false;
  if (shield && c[0] === '3') return c[1] === top[1];
  return c[0] === top[0] || (top[0] === '2' && c[0] === 'A' && c[1] === top[1]); // 2는 2나 같은 무늬 A로, A는 A로
}
const PLAIN = '45689T';                    // 첫 카드는 아무 효과가 없는 숫자로 시작한다

export class OneCardRound implements Round<Action, OneCardEvent> {
  #s: State; #random: Random;
  private constructor(s: State, random: Random) { this.#s = s; this.#random = random; }
  static start(seats: Seat[], lead: Seat, rules: Settings, random: Random): { round: OneCardRound; events: OneCardEvent[] } {
    const deck = shuffle([...shuffled(random), ...rules.joker ? [BLACK_JOKER, COLOR_JOKER] : []], random), n = Math.min(rules.hand, Math.floor((deck.length - policy.spare) / seats.length));
    const hands = seats.map(seat => ({ seat, cards: deck.splice(-n) })), [top] = deck.splice(deck.findLastIndex(c => PLAIN.includes(c[0])), 1);
    return { round: new OneCardRound({ rules, hands, deck, pile: [top], suit: top[1] as Suit, chosen: false, dir: 1, turn: lead, debt: 0, alone: null, places: [], busts: [], got: null, run: 0, stuck: 0 }, random), events: [{ type: 'opened', card: top }] };
  }
  static resume(saved: unknown, random: Random) { return new OneCardRound(structuredClone(saved as State), random); }
  save() { return structuredClone(this.#s); }

  #hand(seat: Seat) { return this.#s.hands.find(h => h.seat === seat)!.cards; }
  alive() { const s = this.#s; return s.hands.map(h => h.seat).filter(x => !s.places.includes(x) && !s.busts.includes(x)); }
  get over() { return this.alive().length < 2 || (this.#s.rules.finish === 'first' && this.#s.places.length > 0) || this.#s.stuck >= this.alive().length; }
  turn() { const s = this.#s; if (this.over) return null; if (s.run) return { seats: [s.turn], ...policy.more }; return s.alone === null ? { seats: [s.turn] } : { seats: [s.turn], also: this.alive(), think: policy.aloneThink }; }
  playable(seat: Seat): Card[] { const s = this.#s; if (this.over || s.turn !== seat) return []; const top = s.pile.at(-1)!; if (s.run) return this.#hand(seat).filter(c => c[0] === top[0]); return this.#hand(seat).filter(c => fits(c, s.pile.at(-1)!, s.suit, s.debt, s.rules.shield)); }

  /** 더미가 떨어지면 맨 위 한 장만 두고 낸 카드를 섞어 쓴다. 그래도 모자라면 있는 만큼만 */
  #take(seat: Seat, n: number): number {
    const s = this.#s, got: Card[] = [];
    while (got.length < n) { if (!s.deck.length) { s.deck = shuffle(s.pile.splice(0, s.pile.length - 1), this.#random); if (!s.deck.length) break; } got.push(s.deck.pop()!); }
    this.#hand(seat).push(...got); s.got = { seat, cards: got }; return got.length;
  }
  act(seat: Seat, a: Action): Acted<OneCardEvent> {
    const s = this.#s, events: OneCardEvent[] = []; if (this.over) throw new IllegalAction('over');
    if (a.type === 'shout') {
      if (s.alone === null || !this.alive().includes(seat)) throw new IllegalAction('nothing to shout'); const who = s.alone; s.alone = null;
      if (who === seat) events.push({ type: 'shouted', seat }); else { this.#take(who, policy.caught); events.push({ type: 'caught', seat: who, by: seat }); }
      return { events, same: true };
    }
    if (s.turn !== seat) throw new IllegalAction('not your turn');
    if (a.type === 'stop') { if (!s.run) throw new IllegalAction('nothing to stop'); this.#pass(seat, events); return { events }; }
    if (a.type === 'draw') {
      if (s.run) throw new IllegalAction('already played');
      s.alone = null; const attack = s.debt > 0, count = this.#take(seat, s.debt || 1); events.push({ type: 'drew', seat, count, attack }); s.debt = 0; s.stuck = count ? 0 : s.stuck + 1;
      const hand = this.#hand(seat); s.turn = after(this.alive(), seat, s.dir);
      if (s.rules.bust && hand.length > s.rules.bust) { s.busts.push(seat); s.deck = shuffle([...s.deck, ...hand.splice(0)], this.#random); s.got = null; events.push({ type: 'busted', seat }); }
      return { events };
    }
    const c = a.card, hand = this.#hand(seat); if (!this.playable(seat).includes(c)) throw new IllegalAction('cannot play');
    hand.splice(hand.indexOf(c), 1); s.pile.push(c); s.alone = s.got = null; s.stuck = 0; s.chosen = c[0] === '7'; s.suit = isJoker(c) ? null : s.chosen ? a.suit ?? c[1] as Suit : c[1] as Suit;
    s.debt = s.debt && c[0] === '3' ? 0 : s.debt + attackOf(c); events.push({ type: 'played', seat, card: c, suit: s.chosen ? s.suit : null });
    s.run++;
    // 같은 숫자가 더 있으면 차례를 넘기지 않고 기다린다. 조커는 한 장씩만
    if (!s.rules.many || isJoker(c) || !hand.some(x => x[0] === c[0])) this.#pass(seat, events);
    return { events };
  }
  /** 이어 내기가 끝났다. 특별한 카드는 낸 장수만큼 듣고, 차례가 넘어간다 */
  #pass(seat: Seat, events: OneCardEvent[]) {
    const s = this.#s, hand = this.#hand(seat), c = s.pile.at(-1)!, n = s.run, all = this.alive(); s.run = 0; if (c[0] === 'Q' && n % 2) s.dir = -s.dir as 1 | -1;
    /** J는 낸 장수만큼 건너뛴다. 모두를 건너뛰면 다시 내 차례 */
    const skip = (from: Seat) => { for (let i = Math.min(n, all.length - 1); i > 0; i--) from = after(all, from, s.dir); return from; };
    // K는 몇 장을 내도 한 번 더. 둘이 할 때는 Q도 J처럼 한 번 더가 된다
    const again = hand.length > 0 && (c[0] === 'K' || (c[0] === 'Q' && all.length === 2)), next = after(all, seat, s.dir); s.turn = again ? seat : c[0] === 'J' ? skip(next) : next;
    if (!hand.length) {
      s.places.push(seat); events.push({ type: 'finished', seat, place: s.places.length });
      if (s.turn === seat) s.turn = after(this.alive(), seat, s.dir);
    } else if (hand.length === 1 && s.rules.shout) s.alone = seat;
  }
  giveUp(): Action { return { type: this.#s.run ? 'stop' : 'draw' }; }

  // ---------- view가 골라 담을 것 ----------
  handOf(seat: Seat): Card[] { return [...this.#hand(seat)]; }
  countOf(seat: Seat) { return this.#s.hands.find(h => h.seat === seat)?.cards.length ?? 0; }
  gotOf(seat: Seat): Card[] { return this.#s.got?.seat === seat ? [...this.#s.got.cards] : []; }
  bustOf(seat: Seat) { return this.#s.busts.includes(seat); }
  /** 손을 비운 순서, 남은 장수가 적은 순서, 늦게 탈락한 순서 */
  get ranking(): Seat[] | null { const s = this.#s; return !this.over ? null : [...s.places, ...this.alive().sort((a, b) => this.countOf(a) - this.countOf(b)), ...[...s.busts].reverse()]; }
  placeOf(seat: Seat) { const i = this.#s.places.indexOf(seat); return i < 0 ? null : i + 1; }
  get table() { const s = this.#s; return { top: s.pile.at(-1)!, suit: s.suit, debt: s.debt, dir: s.dir, deck: s.deck.length, alone: s.alone, more: s.run > 0 }; }
}
