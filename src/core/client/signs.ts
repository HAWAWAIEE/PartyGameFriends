// 손짓의 화면 쪽 통로. 내 것은 정해진 간격으로 보내고, 남의 것은 가장 새것만 갖고 있는다.
import type { Seat, SignDown, SignUp } from '../contracts/index.ts';
import { policy } from '../policy/index.ts';
import type { SignFeed } from '../screen/index.ts';

const P = policy.sign;
export class SignLink implements SignFeed {
  #send: (m: SignUp) => void; #now: () => number; #at: { round: number; turn: number } | null = null; #n = 0;
  #mine: object | null = null; #last = ''; #sent = -Infinity; #timer: ReturnType<typeof setTimeout> | undefined; #off = 0;
  #theirs = new Map<Seat, { m: SignDown; at: number }>();
  constructor(send: (m: SignUp) => void, now: () => number = () => performance.now()) { this.#send = send; this.#now = now; }
  /** 차례가 바뀌면 앞의 손짓은 끝난 것이다 */
  turn(at: { round: number; turn: number } | null) { if (at?.round === this.#at?.round && at?.turn === this.#at?.turn) return; this.#at = at; this.#theirs.clear(); this.#mine = null; this.#last = ''; this.#off = 0; clearTimeout(this.#timer); this.#timer = undefined; }
  show(data: object | null) { if (!this.#at || (data === null && this.#mine === null)) return; if (data === null) this.#off = 2; this.#mine = data; this.#beat(); }
  #beat() {
    if (this.#timer || !this.#at) return; const wait = P.sendMs - (this.#now() - this.#sent); if (wait > 0) { this.#timer = setTimeout(() => { this.#timer = undefined; this.#beat(); }, wait); return; }
    if (this.#mine === null && !this.#off) return; const raw = JSON.stringify(this.#mine); // 뗐다는 소식은 사라질 수 있으니 두 번 보낸다
    if (this.#mine === null) this.#off--; else if (raw === this.#last && this.#now() - this.#sent < P.beatMs) { this.#timer = setTimeout(() => { this.#timer = undefined; this.#beat(); }, P.sendMs); return; }
    this.#last = raw; this.#sent = this.#now(); this.#send({ type: 'sign', ...this.#at, n: ++this.#n, data: this.#mine }); this.#timer = setTimeout(() => { this.#timer = undefined; this.#beat(); }, P.sendMs);
  }
  got(m: SignDown) { const old = this.#theirs.get(m.seat); if (m.round !== this.#at?.round || m.turn !== this.#at.turn || (old && old.m.n >= m.n)) return; this.#theirs.set(m.seat, { m, at: this.#now() }); }
  all<S>(): { seat: Seat; data: S }[] { const now = this.#now(); return [...this.#theirs.values()].flatMap(({ m, at }) => m.data !== null && now - at < P.lostMs ? [{ seat: m.seat, data: m.data as S }] : []); }
}
