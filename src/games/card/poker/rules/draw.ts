// 파이브 카드 드로우. 5장 -> 베팅(predraw) -> 교환(draw) -> 베팅(postdraw) -> 쇼다운. 노리밋, 블라인드 방식.
import type { Action, Card, HandSnapshot, LegalActions, PokerEvent, Seat, Street } from '../contracts.ts';
import { describe, score, shuffled } from './cards.ts';
import { IllegalAction, type Hand, type PublicHand, type StartOptions } from './hand.ts';

interface P { seat: Seat; stack: number; hand: Card[]; status: 'active' | 'folded' | 'allIn'; bet: number; invested: number; drawn: number | null; won: number }
interface State {
  street: Street; button: Seat; big: number; maxDiscard: number; showLosers: boolean; deck: Card[]; players: P[];
  toMatch: number;       // 따라가야 하는 총액. 빅블라인드가 모자라게 내도 이 값은 그대로다
  minRaise: number; lastRaise: number;
  pending: Seat[];       // 아직 차례가 남은 자리
  canRaise: Seat[]; turn: Seat | null; showdown: boolean;
  muck?: Card[]; seed?: number;   // 버린 카드와, 그것을 다시 섞을 난수의 씨앗
}

export class DrawHand implements Hand {
  readonly game = 'draw' as const;
  #s: State;
  private constructor(state: State) { this.#s = state; }

  static start(o: StartOptions): { hand: DrawHand; events: PokerEvent[] } {
    const deck = shuffled(o.random);
    const players = o.seats.map(({ seat, stack }): P => ({ seat, stack, hand: deck.splice(-5), status: 'active', bet: 0, invested: 0, drawn: null, won: 0 }));
    const h = new DrawHand({
      street: 'predraw', button: o.button, big: o.blinds.big, maxDiscard: o.maxDiscard, showLosers: o.showLosers, deck, players,
      toMatch: o.blinds.big, lastRaise: o.blinds.big, minRaise: o.blinds.big * 2, pending: [], canRaise: [], turn: null, showdown: false, muck: [], seed: Math.floor(o.random() * 2 ** 31),
    });
    const order = h.#from(o.button, () => true);
    const [sb, bb] = order.length === 2 ? [order[1], order[0]] : order;
    const events: PokerEvent[] = [
      { type: 'blind', seat: sb.seat, put: h.#put(sb, o.blinds.small) },
      { type: 'blind', seat: bb.seat, put: h.#put(bb, o.blinds.big) },
    ];
    h.#open(bb.seat); h.#advance(events);
    return { hand: h, events };
  }
  static resume(saved: HandSnapshot): DrawHand { return new DrawHand(structuredClone(saved.data as State)); }
  save(): HandSnapshot { return { game: 'draw', data: structuredClone(this.#s) }; }

  #p(seat: Seat) { return this.#s.players.find(p => p.seat === seat)!; }
  #from(seat: Seat, ok: (p: P) => boolean): P[] {
    const out: P[] = [];
    for (let i = 1; i <= 8; i++) { const p = this.#p((seat + i) % 8); if (p && ok(p)) out.push(p); }
    return out;
  }
  /** 덱이 떨어지면 앞사람들이 버린 카드를 섞어 새 덱으로 쓴다 */
  #deal(n: number): Card[] {
    const s = this.#s, got = s.deck.splice(Math.max(0, s.deck.length - n)); if (got.length === n) return got;
    const old = s.muck ?? []; let seed = s.seed ?? 1; s.muck = [];
    for (let i = old.length - 1; i > 0; i--) { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; const j = Math.floor(seed / 0x80000000 * (i + 1)); [old[i], old[j]] = [old[j], old[i]]; }
    s.seed = seed; s.deck = old; return [...got, ...s.deck.splice(s.deck.length - (n - got.length))];
  }
  #live() { return this.#s.players.filter(p => p.status !== 'folded'); }
  #put(p: P, n: number) { n = Math.min(n, p.stack); p.stack -= n; p.bet += n; p.invested += n; if (!p.stack) p.status = 'allIn'; return n; }
  #open(after: Seat) { const q = this.#from(after, p => p.status === 'active').map(p => p.seat); this.#s.pending = q; this.#s.canRaise = [...q]; }

  public(): PublicHand {
    const s = this.#s, show = s.showdown;
    const best = Math.max(0, ...s.players.map(p => p.won));
    return {
      street: s.street, board: [], turn: s.turn, over: s.street === 'showdown', pot: s.players.reduce((t, p) => t + p.invested, 0),
      players: new Map(s.players.map(p => [p.seat, {
        stack: p.stack, bet: p.bet, status: p.status, cardCount: p.hand.length, drawn: p.drawn, won: p.won,
        shown: show && p.status !== 'folded' && (s.showLosers || p.won > 0 || !best) ? [...p.hand] : null,
      }])),
    };
  }
  cardsOf(seat: Seat) { return [...(this.#p(seat)?.hand ?? [])]; }

  legal(): LegalActions | null {
    const s = this.#s; if (s.turn === null) return null;
    if (s.street === 'draw') return { check: false, call: 0, raise: null, discard: s.maxDiscard };
    const p = this.#p(s.turn), call = Math.min(p.stack, Math.max(0, s.toMatch - p.bet)), max = p.bet + p.stack;
    const can = max > s.toMatch && s.canRaise.includes(p.seat) && this.#live().some(q => q !== p && q.status === 'active');
    return { check: call === 0, call, raise: can ? { min: Math.min(max, s.minRaise), max } : null, discard: null };
  }

  act(seat: Seat, a: Action): PokerEvent[] {
    const s = this.#s, L = this.legal();
    if (!L || s.turn !== seat) throw new IllegalAction('not your turn');
    const p = this.#p(seat), events: PokerEvent[] = [], street = s.street;
    if (s.street === 'draw') {
      if (a.type !== 'discard' || a.cards.length > s.maxDiscard || new Set(a.cards).size !== a.cards.length) throw new IllegalAction('bad discard');
      const out = p.hand.filter((_, i) => a.cards.includes(i)), kept = p.hand.filter((_, i) => !a.cards.includes(i));
      p.hand = [...kept, ...this.#deal(out.length)]; (s.muck ??= []).push(...out); // 내가 방금 버린 카드는 내게 돌아오지 않는다
      p.drawn = a.cards.length;
      events.push({ type: 'drew', seat, count: a.cards.length });
    } else {
      let put = 0; const before = s.toMatch;
      if (a.type === 'fold') p.status = 'folded';
      else if (a.type === 'check') { if (!L.check) throw new IllegalAction('cannot check'); }
      else if (a.type === 'call') { if (!L.call) throw new IllegalAction('nothing to call'); put = this.#put(p, L.call); }
      else if (a.type === 'raiseTo') {
        if (!L.raise || !Number.isInteger(a.amount) || a.amount < L.raise.min || a.amount > L.raise.max) throw new IllegalAction('bad amount');
        put = this.#put(p, a.amount - p.bet); s.toMatch = a.amount;
        const rest = this.#from(seat, q => q.status === 'active' && q !== p).map(q => q.seat);
        // 정식 레이즈만 이미 행동한 사람의 재레이즈 권리를 되살린다. 모자란 올인은 콜만 받는다
        if (a.amount - before >= s.lastRaise) { s.lastRaise = a.amount - before; s.canRaise = [...rest]; }
        s.minRaise = a.amount + s.lastRaise; s.pending = [seat, ...rest];
      } else throw new IllegalAction('bad action');
      s.canRaise = s.canRaise.filter(x => x !== seat);
      const move = a.type === 'raiseTo' ? (before ? 'raise' : 'bet') : a.type;
      events.push({ type: 'acted', seat, street, move, put, total: p.bet, allIn: p.status === 'allIn' });
    }
    s.pending = s.pending.filter(x => x !== seat);
    this.#advance(events);
    return events;
  }

  #advance(events: PokerEvent[]) {
    const s = this.#s, live = this.#live(); s.turn = null;
    if (live.length === 1) return this.#finish(events);
    if (s.street !== 'draw') {
      const active = live.filter(p => p.status === 'active');
      s.pending = s.pending.filter(x => this.#p(x).status === 'active');
      // 혼자 남은 사람은 더 낼 것이 없으면 물어볼 필요가 없다
      if (active.length === 1 && active[0].bet >= Math.max(...live.filter(p => p !== active[0]).map(p => p.bet))) s.pending = [];
    }
    if (s.pending.length) { s.turn = s.pending[0]; return; }
    if (s.street === 'predraw') {
      this.#closeBets(events); s.street = 'draw';
      s.pending = this.#from(s.button, p => p.status !== 'folded').map(p => p.seat); s.turn = s.pending[0];
      events.push({ type: 'streetOpened', street: 'draw', board: [] }); return;
    }
    if (s.street === 'draw') {
      s.street = 'postdraw'; s.lastRaise = s.minRaise = s.big; this.#open(s.button);
      if (live.filter(p => p.status === 'active').length < 2) s.pending = [];
      if (s.pending.length) { s.turn = s.pending[0]; events.push({ type: 'streetOpened', street: 'postdraw', board: [] }); return; }
    }
    this.#finish(events);
  }
  #closeBets(events: PokerEvent[]) {
    const s = this.#s, by = [...s.players].sort((a, b) => b.invested - a.invested), over = by[0].invested - (by[1]?.invested ?? 0);
    if (over > 0) { // 받아 줄 사람이 없는 초과 베팅은 돌려준다
      by[0].stack += over; by[0].invested -= over; if (by[0].status === 'allIn') by[0].status = 'active';
      events.push({ type: 'refund', seat: by[0].seat, amount: over });
    }
    for (const p of s.players) p.bet = 0;
    s.toMatch = 0;
  }
  #finish(events: PokerEvent[]) {
    const s = this.#s; this.#closeBets(events);
    const live = this.#live(); s.showdown = live.length > 1;
    const strength = new Map(live.map(p => [p.seat, s.showdown ? score(p.hand) : 0]));
    let prev = 0;
    const caps = [...new Set(live.map(p => p.invested))].sort((a, b) => a - b);
    caps.forEach((cap, k) => { // 낸 금액이 같은 사람끼리 팟을 나눈다
      const top = k === caps.length - 1 ? Infinity : cap;
      const amount = s.players.reduce((t, p) => t + Math.max(0, Math.min(p.invested, top) - prev), 0); prev = cap;
      const can = live.filter(p => p.invested >= cap), best = Math.min(...can.map(p => strength.get(p.seat)!));
      const winners = this.#from(s.button, p => can.includes(p) && strength.get(p.seat) === best); // 나머지 칩은 버튼 왼쪽부터
      winners.forEach((p, i) => { p.won += Math.floor(amount / winners.length) + (i < amount % winners.length ? 1 : 0); });
    });
    s.street = 'showdown'; s.pending = []; s.turn = null;
    if (s.showdown) events.push({ type: 'streetOpened', street: 'showdown', board: [] });
    for (const p of s.players) if (p.won) {
      p.stack += p.won; events.push({ type: 'potWon', seat: p.seat, amount: p.won, rank: s.showdown ? describe(p.hand).name : null });
    }
  }
}
