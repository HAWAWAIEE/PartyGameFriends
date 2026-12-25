// 실시간 게임의 화면 쪽 통로. 장면은 조금 늦춰 고르게 틀고, 누른 것은 받았다는 답이 올 때까지 거듭 보낸다.
import type { LiveDown, LiveUp } from '../contracts/index.ts';
import { policy } from '../policy/index.ts';
import type { LiveFeed, LiveScene } from '../screen/index.ts';

const P = policy.live, KEEP = 48;
export class LiveLink implements LiveFeed {
  #send: (m: LiveUp) => void; #now: () => number; #ms = 0; #timer: ReturnType<typeof setInterval> | undefined; #off = false;
  #run = 0; #old = 0; #frames: LiveDown[] = []; #at = 0;                 // 받은 장면과, 마지막으로 받은 때
  #late: number[] = []; #base: number | null = null; #drawn = 0;         // 도착이 얼마나 들쭉날쭉한지, 0번 칸을 틀어야 할 때, 마지막으로 그린 때
  #waiting: object[] = []; #first = 1; #sent = 0;                        // 답을 못 받은 것과 그 첫 번호
  constructor(send: (m: LiveUp) => void, now: () => number = () => performance.now()) { this.#send = send; this.#now = now; }
  start(hz: number) { if (this.#timer) return; this.#ms = 1000 / hz; this.#timer = setInterval(() => this.#beat(), P.againMs); }
  stop() { clearInterval(this.#timer); this.#timer = undefined; this.#waiting = []; }
  /** 메뉴를 열었거나 화면을 가렸다. 그동안은 AI가 대신 한다 */
  off(yes: boolean) { if (yes === this.#off) return; this.#off = yes; if (this.#timer) this.#tell(); }
  press(input: object) { if (!this.#timer || !this.#run) return; this.#waiting.push(input); this.#tell(); }
  #beat() { if (this.#now() - this.#sent >= (this.#waiting.length ? P.againMs - 5 : P.beatMs)) this.#tell(); }
  #tell() { if (!this.#run) return; this.#sent = this.#now(); this.#send({ type: 'live', run: this.#run, n: this.#first, i: this.#waiting.slice(0, 8), off: this.#off }); }

  got(m: LiveDown) {
    if (m.run === this.#old) return; // 지난 판의 장면이 늦게 왔다
    if (m.run !== this.#run) { this.#old = this.#run; this.#run = m.run; this.#frames = []; this.#late = []; this.#base = null; this.#waiting = []; this.#first = 1; }
    const got = m.ack + 1 - this.#first; if (got > 0) { this.#waiting.splice(0, got); this.#first += got; }
    const last = this.#frames.at(-1); if (last && m.tick < last.tick) return; this.#at = this.#now();
    if (last?.hold && !m.hold) this.#late = []; if (last?.tick === m.tick) this.#frames.pop(); this.#frames.push(m); if (this.#frames.length > KEEP) this.#frames.shift();
    if (m.hold) this.#base = null; else { this.#late.push(this.#at - m.tick * this.#ms); if (this.#late.length > KEEP) this.#late.shift(); }
  }
  now<F>(): LiveScene<F> | null {
    const last = this.#frames.at(-1), now = this.#now(); if (!last) return null; const quiet = now - this.#at;
    if (last.hold || !this.#late.length) return { data: last.data as F, tick: last.tick, hold: Math.max(1, last.hold - quiet), wait: last.wait || quiet > P.quietMs };
    // 가장 빨리 온 것을 기준으로, 대부분의 장면이 도착해 있을 만큼 늦춘다. 바뀔 때는 티 나지 않게 조금씩 옮긴다
    const sorted = [...this.#late].sort((a, b) => a - b), least = sorted[0], most = sorted[Math.floor((sorted.length - 1) * .9)], goal = least + Math.min(P.jitterMs[1], Math.max(P.jitterMs[0], most - least + 4)), step = Math.max(0, now - this.#drawn) * .08;
    this.#base = this.#base === null || Math.abs(goal - this.#base) > 400 ? goal : this.#base + Math.max(-step, Math.min(step, goal - this.#base)); this.#drawn = now;
    const tick = (now - this.#base) / this.#ms, i = this.#frames.findLastIndex(f => f.tick <= tick);
    return { data: this.#frames[Math.max(0, i)].data as F, tick, hold: 0, wait: quiet > P.quietMs };
  }
}
