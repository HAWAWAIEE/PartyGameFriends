// 실시간 게임을 돌리는 곳. 방장 기기에 하나만 있다. 방이 판을 시작하면 세계를 만들어 움직이고, 끝나면 결과를 방에 넘긴다.
import type { Games, LiveDown, LiveUp, LiveWorld, Random, RoomSnapshot, Seat } from '../contracts/index.ts';
import { policy } from '../policy/index.ts';

const P = policy.live;
export interface LiveOptions { games: Games; random: Random; now(): number; send(member: string, m: LiveDown): void; members(): string[]; finish(round: number, outcome: unknown): void }
interface Person { seat: Seat; heard: number; off: boolean; online: boolean; away: boolean; got: number }
interface Run { id: number; round: number; hz: number; world: LiveWorld; schema: { safeParse(x: unknown): { success: boolean; data?: unknown } }; tick: number; people: Map<string, Person>; hold: number; wait: boolean; debt: number; sent: number; dirty: boolean; done: boolean }

export class LiveRunner {
  #o: LiveOptions; #run: Run | null = null; #last: number; #paused = false; #heard = new Map<string, { at: number; n: number }>();
  constructor(o: LiveOptions) { this.#o = o; this.#last = o.now(); }
  get running() { return this.#run !== null; }

  /** 방이 바뀔 때마다. 새 판이면 시작하고, 그 판이 아니면 치운다 */
  sync(r: RoomSnapshot | null) {
    const game = r && this.#o.games.find(g => g.id === r.game), live = r?.phase === 'playing' ? game?.live : undefined; if (!r || !live) { this.#run = null; return; }
    const now = this.#o.now();
    if (this.#run?.round !== r.round) {
      const seats = r.dealt.map(seat => { const s = r.seats[seat]!; return s.kind === 'ai' ? { seat, id: s.bot.id, name: s.bot.name, kind: 'ai' as const, bot: s.bot } : { seat, id: s.member, name: r.members.find(m => m.id === s.member)!.name, kind: 'human' as const, bot: null }; });
      this.#run = { id: 1 + Math.floor(this.#o.random() * 2 ** 31), round: r.round, hz: live.hz, world: live.begin({ seats, settings: r.settings, random: this.#o.random }), schema: live.input, tick: 0, hold: P.startMs, wait: false, debt: 0, sent: -Infinity, dirty: true, done: false,
        people: new Map(seats.flatMap(s => s.kind === 'human' ? [[s.id, { seat: s.seat, heard: now, off: false, online: true, away: false, got: 0 }]] : [])) };
      this.#last = now;
    }
    for (const [id, p] of this.#run.people) { const m = r.members.find(x => x.id === id); p.online = !!m?.online && !m.leaving; }
    this.#run.sent = -Infinity; this.#send(now); // 방금 들어온 사람도 바로 본다
  }
  hear(member: string, m: LiveUp) {
    const run = this.#run, p = run?.people.get(member), now = this.#o.now(), h = this.#heard.get(member); if (!run || !p || m.run !== run.id) return;
    if (!h || now - h.at >= 1000) this.#heard.set(member, { at: now, n: 1 }); else if (++h.n > P.perSec) return;
    p.heard = now; p.off = m.off;
    m.i.forEach((x, k) => { if (m.n + k !== p.got + 1) return; p.got++; const i = run.schema.safeParse(x); if (i.success) run.world.input(p.seat, i.data); });
  }
  /** 방장이 화면을 떠났다. 돌아올 때까지 모두 멈춘다 */
  pause(yes: boolean) { this.#paused = yes; this.advance(); }

  /** 자주 불러 주면 지난 시간만큼 움직인다 */
  advance() {
    const now = this.#o.now(), gap = now - this.#last, run = this.#run; this.#last = now; if (!run || run.done) return;
    for (const p of run.people.values()) { const away = !p.online || p.off || now - p.heard > P.awayMs + (gap > P.sleptMs ? gap : 0); if (away !== p.away) { p.away = away; run.world.away(p.seat, away); } }
    run.wait = this.#paused || [...run.people.values()].every(p => p.away); // 사람이 아무도 안 보면 기다린다. 혼자 하다가 메뉴를 열어도 멈춘다
    if (run.wait || gap > P.sleptMs) run.hold = Math.max(run.hold, P.resumeMs); else if (run.hold > 0) run.hold = Math.max(0, run.hold - gap); else {
      const ms = 1000 / run.hz; run.debt += gap; while (run.debt >= ms && !run.done) {
        run.debt -= ms; run.tick++; if (run.world.step()) run.dirty = true;
        const outcome = run.world.outcome(); if (outcome) { run.done = true; run.sent = -Infinity; this.#send(now); this.#o.finish(run.round, outcome); return; }
      }
    }
    if (run.hold ? now - run.sent >= P.holdSendMs : run.dirty && now - run.sent >= P.sendMs) this.#send(now);
  }
  #send(now: number) {
    const run = this.#run!; run.sent = now; run.dirty = false; const data = run.world.frame();
    for (const id of this.#o.members()) this.#o.send(id, { type: 'live', run: run.id, tick: run.tick, hold: Math.ceil(run.hold), wait: run.wait, ack: run.people.get(id)?.got ?? 0, data });
  }
}
