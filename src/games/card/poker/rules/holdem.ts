// 텍사스 홀덤. 규칙은 @pokertools/engine에 맡기고, 여기서는 Hand 모양으로 맞춘다.
import { PokerEngine, type Snapshot } from '@pokertools/engine';
import type { Action, Card, HandSnapshot, LegalActions, Random, PokerEvent, Seat, Street } from '../contracts.ts';
import { describe } from './cards.ts';
import { IllegalAction, type Hand, type PublicHand, type StartOptions } from './hand.ts';

type State = PokerEngine['state'];
interface Data { showLosers: boolean; seats: Seat[]; engine: Snapshot }
const STREET: Record<string, Street> = { PREFLOP: 'preflop', FLOP: 'flop', TURN: 'turn', RIVER: 'river', SHOWDOWN: 'showdown' };
const OPENS: [number, Street][] = [[3, 'flop'], [4, 'turn'], [5, 'river']];

/** 난수 함수는 저장본에 담기지 않는다. 되살릴 때마다 다시 넣어야 다음 카드를 섞을 수 있다 */
const restore = (snap: Snapshot, random: Random) =>
  PokerEngine.restore({ ...snap, config: { ...snap.config, randomProvider: random } });

/**
 * 엔진은 버튼 옆이 빈자리면 스몰블라인드를 건너뛴다(데드 스몰블라인드). 드로우와 규칙이 달라지지 않게,
 * 카드를 받는 사람만 빈틈없이 앉힌다. 엔진의 k번 자리가 테이블의 seats[k]번 자리다.
 */
export class HoldemHand implements Hand {
  readonly game = 'holdem' as const;
  #e: PokerEngine; #seats: Seat[]; #showLosers: boolean;
  private constructor(engine: PokerEngine, seats: Seat[], showLosers: boolean) { this.#e = engine; this.#seats = seats; this.#showLosers = showLosers; }

  static start(o: StartOptions): { hand: HoldemHand; events: PokerEvent[] } {
    const list = [...o.seats].sort((a, b) => a.seat - b.seat), n = list.length, button = list.findIndex(x => x.seat === o.button);
    const fresh = new PokerEngine({ smallBlind: o.blinds.small, bigBlind: o.blinds.big, maxPlayers: n, randomProvider: o.random });
    list.forEach(({ stack }, k) => fresh.sit(k, `p${k}`, `p${k}`, stack));
    // 엔진은 판을 시작할 때 버튼을 한 칸 옮긴다. 버튼은 방의 것이므로 한 칸 앞에 놓고 시작한다
    const e = restore({ ...fresh.snapshot, buttonSeat: (button + n - 1) % n }, o.random);
    e.deal();
    if (e.state.buttonSeat !== button) throw new Error('button moved');
    const h = new HoldemHand(e, list.map(x => x.seat), o.showLosers), events: PokerEvent[] = [];
    const [sb, bb] = n === 2 ? [button, 1 - button] : [(button + 1) % n, (button + 2) % n];
    for (const [k, blind] of [[sb, o.blinds.small], [bb, o.blinds.big]])
      events.push({ type: 'blind', seat: list[k].seat, put: Math.min(blind, list[k].stack) });
    h.#after(null, events);
    return { hand: h, events };
  }
  static resume(saved: HandSnapshot, random: Random): HoldemHand {
    const d = structuredClone(saved.data as Data);
    return new HoldemHand(restore(d.engine, random), d.seats, d.showLosers);
  }
  save(): HandSnapshot {
    // 되돌리기용 이전 상태는 쓰지 않으니 빼고 저장한다
    const engine = { ...this.#e.snapshot, previousStates: [] };
    return { game: 'holdem', data: { showLosers: this.#showLosers, seats: this.#seats, engine: JSON.parse(JSON.stringify(engine)) } satisfies Data };
  }

  #live(s: State) { return s.players.filter(p => p && (p.status === 'ACTIVE' || p.status === 'ALL_IN')) as NonNullable<State['players'][number]>[]; }
  #won(s: State) { const m = new Map<Seat, number>(); for (const w of s.winners ?? []) m.set(w.seat, (m.get(w.seat) ?? 0) + w.amount); return m; }

  public(): PublicHand {
    const s = this.#e.state, over = s.winners !== null, won = this.#won(s), showdown = over && this.#live(s).length > 1;
    return {
      street: over ? 'showdown' : STREET[s.street], board: [...s.board] as Card[], turn: over || s.actionTo === null ? null : this.#seats[s.actionTo], over,
      pot: over ? [...won.values()].reduce((a, b) => a + b, 0) : s.players.reduce((t, p) => t + (p?.totalInvestedThisHand ?? 0), 0),
      players: new Map(s.players.flatMap(p => p && p.hand?.length ? [[this.#seats[p.seat], {
        stack: p.stack, bet: over ? 0 : p.betThisStreet, cardCount: p.hand.length, drawn: null, won: won.get(p.seat) ?? 0,
        status: p.status === 'ACTIVE' ? 'active' as const : p.status === 'ALL_IN' ? 'allIn' as const : 'folded' as const,
        shown: showdown && (p.status === 'ACTIVE' || p.status === 'ALL_IN') && (this.#showLosers || won.has(p.seat)) ? [...p.hand] as Card[] : null,
      }] as const] : [])),
    };
  }
  cardsOf(seat: Seat) { return [...(this.#e.state.players[this.#seats.indexOf(seat)]?.hand ?? [])] as Card[]; }

  legal(): LegalActions | null {
    const s = this.#e.state; if (s.winners || s.actionTo === null) return null;
    const p = s.players[s.actionTo]!, mine = p.betThisStreet;
    const top = Math.max(0, ...s.currentBets.values()), price = s.street === 'PREFLOP' ? Math.max(top, s.bigBlind) : top;
    const call = Math.min(p.stack, Math.max(0, price - mine)), max = mine + p.stack;
    let raise: LegalActions['raise'] = null;
    if (max > price && this.#live(s).some(q => q.seat !== p.seat && q.status === 'ACTIVE')) {
      // 재레이즈 권리(모자란 올인 뒤에는 콜만)는 엔진이 판단한다
      const ok = this.#e.validate({ type: price ? 'RAISE' : 'BET', playerId: p.id, amount: max } as never).valid;
      if (ok) raise = { min: Math.min(max, price ? s.minRaise : s.bigBlind), max };
    }
    return { check: call === 0, call, raise, discard: null };
  }

  act(seat: Seat, a: Action): PokerEvent[] {
    const s = this.#e.state, L = this.legal(), k = this.#seats.indexOf(seat);
    if (!L || s.actionTo !== k) throw new IllegalAction('not your turn');
    const playerId = `p${k}`, price = Math.max(s.street === 'PREFLOP' ? s.bigBlind : 0, ...s.currentBets.values());
    const before = s.players[k]!;
    let cmd: { type: string; playerId: string; amount?: number };
    if (a.type === 'fold') cmd = { type: 'FOLD', playerId };
    else if (a.type === 'check' && L.check) cmd = { type: 'CHECK', playerId };
    else if (a.type === 'call' && L.call) cmd = { type: 'CALL', playerId };
    else if (a.type === 'raiseTo' && L.raise && Number.isInteger(a.amount) && a.amount >= L.raise.min && a.amount <= L.raise.max)
      cmd = { type: price ? 'RAISE' : 'BET', playerId, amount: a.amount };
    else throw new IllegalAction(a.type);
    const street = STREET[s.street];
    this.#e.act(cmd as never);
    const put = a.type === 'raiseTo' ? a.amount - before.betThisStreet : a.type === 'call' ? L.call : 0;
    const move = a.type === 'raiseTo' ? (price ? 'raise' : 'bet') : a.type as 'fold' | 'check' | 'call';
    const events: PokerEvent[] = [{ type: 'acted', seat, street, move, put, total: before.betThisStreet + put, allIn: put > 0 && put === before.stack }];
    this.#after(s, events);
    return events;
  }

  /** 행동 뒤에 저절로 일어난 일(카드 공개, 초과분 환급, 정산)을 이벤트로 옮긴다 */
  #after(before: State | null, events: PokerEvent[]) {
    const s = this.#e.state, had = before?.board.length ?? 0;
    for (const [n, street] of OPENS) if (had < n && s.board.length >= n) events.push({ type: 'streetOpened', street, board: s.board.slice(0, n) as Card[] });
    for (const h of s.actionHistory.slice(before?.actionHistory.length ?? 0))
      if (h.action.type === 'UNCALLED_BET_RETURNED') events.push({ type: 'refund', seat: this.#seats[h.seat!], amount: (h.action as { amount: number }).amount });
    if (!s.winners) return;
    const showdown = this.#live(s).length > 1;
    if (showdown) events.push({ type: 'streetOpened', street: 'showdown', board: [...s.board] as Card[] });
    for (const [k, amount] of this.#won(s))
      events.push({ type: 'potWon', seat: this.#seats[k], amount, rank: showdown ? describe([...this.cardsOf(this.#seats[k]), ...(s.board as Card[])]).name : null });
  }
}
