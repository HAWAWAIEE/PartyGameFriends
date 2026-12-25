// 꼬리잡기의 세계. 방장 기기에서 1초에 30번 움직인다.
import type { LiveWorld, Random, Seat } from '../../../core/contracts/index.ts';
import { steer, strike } from './brain.ts';
import { FLIP, FOOD, ICE, INK, type Brain, type Dir, type Frame, type Happened, type Input, type Outcome, type Score, type Settings, type Snake, type Trick } from './contracts.ts';
import { policy as P } from './policy.ts';
import { ahead, DX, DY } from './way.ts';


type News = Happened extends infer H ? H extends Happened ? Omit<H, 'id' | 'at'> : never : never;
interface State {
  seat: Seat; brain: Brain | null; away: boolean; alive: boolean; catches: number; score: number; out: number | null; last: number;   // last: 탈락할 때의 길이
  body: number[];                                  // 머리부터 꼬리까지의 칸
  grow: number; was: number | null; dir: Dir; turns: Dir[];
  next: number; at: number; per: number; spared: boolean;   // 다음에 움직일 때, 마지막으로 움직인 때, 한 번 봐준 뒤인지
  held: Trick | null; since: number;                        // 갖고 있는 아이템과 그것을 얻은 때
  ink: number; ice: number; flip: number; back: number;
}
export class World implements LiveWorld<Input> {
  readonly w: number; readonly h: number;
  /** 칸마다 누구의 몸인지(0은 빈칸, 아니면 번호 + 1)와 무엇이 놓였는지 */
  readonly bodies: Uint8Array; readonly things: Uint8Array;
  readonly snakes: State[]; tick = 0;
  #set: Settings; #random: Random; #end: number; #events: Happened[] = []; #ids = 0; #trickAt: number; #changed = true; #shut = 0; #lanes = new Set<number>(); #soon: number | null;

  constructor(seats: { seat: Seat; brain: Brain | null }[], settings: Settings, random: Random) {
    const [, w, h] = P.boards.find(([n]) => seats.length <= n)!; this.w = w; this.h = h; this.bodies = new Uint8Array(w * h); this.things = new Uint8Array(w * h);
    this.#set = settings; this.#random = random; this.#end = settings.mode === 'score' ? settings.seconds * P.hz : Infinity; this.#soon = settings.mode === 'death' ? P.shut.after : null; this.#trickAt = this.#between(P.trickEvery);
    this.snakes = seats.map(({ seat, brain }) => ({ seat, brain, away: false, alive: false, catches: 0, score: 0, out: null, last: 0, body: [], grow: 0, was: null, dir: 0, turns: [], next: 0, at: 0, per: P.per[settings.speed], spared: false, held: null, since: 0, ink: 0, ice: 0, flip: 0, back: 0 }));
    for (const s of this.snakes) if (!this.#place(s, 0, P.clearAtStart)) this.#place(s, 0); this.#lanes.clear(); this.#feed();
  }
  /** 한 칸 옆. 벽이면 -1 */
  beside(cell: number, d: number): number { const x = cell % this.w + DX[d], y = Math.floor(cell / this.w) + DY[d], c = y * this.w + x; return x < 0 || y < 0 || x >= this.w || y >= this.h || this.#depth(c) < this.#shut ? -1 : c; }
  /** 바깥 벽에서 몇 줄 안쪽인지 */
  #depth(cell: number) { const x = cell % this.w, y = Math.floor(cell / this.w); return Math.min(x, y, this.w - 1 - x, this.h - 1 - y); }
  /** 곧 벽이 될 칸 */
  closing(cell: number) { return this.#soon !== null && this.#soon - this.tick < P.shut.warn && this.#depth(cell) <= this.#shut; }
  /** 이 뱀에게서 물 수 있는 꼬리가 시작하는 곳. 이 번호부터 끝까지가 꼬리다 */
  tailFrom(s: State) { return this.#set.bite ? Math.max(P.tailLeft, s.body.length - P.tail) : Infinity; }
  #between([a, b]: readonly [number, number]) { return a + (b - a) * this.#random(); }
  #tell(e: News) { this.#events.push({ ...e, id: ++this.#ids, at: this.tick } as Happened); if (this.#events.length > P.eventsMost) this.#events.shift(); }

  input(seat: Seat, i: Input) {
    const s = this.snakes.find(x => x.seat === seat); if (!s?.alive) return; if ('use' in i) return this.#use(s);
    // 두 번까지 미리 받아 둔다. 앞서 받아 둔 것 다음의 방향을 기준으로 세서, 빨리 두 번 누르면 되돌아간다
    if (s.turns.length > 1) return; const way = this.tick < s.flip ? -i.turn : i.turn; s.turns.push((((s.turns.at(-1) ?? s.dir) + way + 4) % 4) as Dir); if (s.spared) s.next = this.tick + 1; // 박기 직전에 꺾었으면 바로 꺾어 준다
  }
  away(seat: Seat, yes: boolean) { const s = this.snakes.find(x => x.seat === seat); if (s) { s.away = yes; s.turns = []; this.#changed = true; } }

  step(): boolean {
    this.tick++; const changed = this.#changed; this.#changed = false; if (this.tick > this.#end) return changed;
    // 같은 때에 움직이는 뱀은 때마다 다른 사람부터 움직인다. 늘 앞자리가 먼저면 정면으로 부딪힐 때 불공평하다
    const n = this.snakes.length; for (let k = 0; k < n; k++) { const s = this.snakes[(k + this.tick) % n]; if (!s.alive) { if (s.out === null && this.tick >= s.back && this.#place(s, P.waitAfter)) this.#changed = true; } else if (this.tick >= s.next) this.#move(s); }
    if (this.#set.mode === 'death') this.#close();
    if (this.tick >= this.#trickAt) this.#dropTrick(); this.#feed(); return changed || this.#changed;
  }
  /** 데스매치: 벽을 좁히고, 하나만 남으면 끝낸다 */
  #close() {
    const hurry = !this.snakes.some(s => s.alive && !s.brain); if (hurry) this.#soon = Math.min(this.#soon!, this.tick + P.shut.hurry);
    if (this.tick >= this.#soon!) {
      this.#changed = true; const ring = this.#shut++; this.#soon = this.tick + (hurry ? P.shut.hurry : P.shut.every); this.things.forEach((_, c) => { if (this.#depth(c) <= ring) this.things[c] = 0; });
      for (const s of this.snakes) { if (!s.alive) continue; const at = s.body.findIndex(c => this.#depth(c) <= ring); if (at < 0) continue; if (at < P.tailLeft) { this.#pop(s, null); continue; } for (const c of s.body.splice(at)) this.bodies[c] = 0; s.was = null; s.grow = 0; } // 벽에 낀 꼬리는 잘린다
      this.things.forEach((_, c) => { if (this.#depth(c) <= ring) this.things[c] = 0; });
    }
    if (this.snakes.filter(s => s.alive).length < 2) { this.#end = this.tick; this.#changed = true; }
  }
  #per(s: State) { const base = P.per[this.#set.speed]; return this.tick < s.ice ? Math.round(base * P.iceBy) : base; }
  #move(s: State) {
    this.#changed = true; const brain = s.brain ?? (s.away ? P.stand : null);
    if (brain) { const go = steer(this, s, brain, this.#random); s.turns = go === s.dir ? [] : [go]; if (s.brain && s.held && strike(this, s, s.brain, this.#random)) this.#use(s); } // 자리를 비운 사람의 아이템은 남겨 둔다
    const dir = s.turns[0] ?? s.dir, to = this.beside(s.body[0], dir), hit = to < 0 ? null : this.#hit(s, to);
    if (to < 0 || hit && !hit.tail) {
      if (!s.spared) { s.spared = true; s.turns = []; s.next = this.tick + P.per[this.#set.speed]; return; } // 화면에 늦게 보인 만큼, 한 칸 갈 시간을 더 준다
      const other = hit?.of ?? null;
      if (other && hit!.head && other !== s && other.body.length <= s.body.length) { const even = other.body.length === s.body.length; this.#pop(other, s); if (even) this.#pop(s, other); if (even) return; }
      else return this.#pop(s, other === s ? null : other);
    }
    if (hit?.tail) { const lost = hit.of.body.splice(this.tailFrom(hit.of)); for (const c of lost) this.bodies[c] = 0; hit.of.was = null; s.grow += lost.length; s.score += lost.length * P.points.tail; this.#tell({ type: 'bite', seat: s.seat, from: hit.of.seat, n: lost.length }); }
    s.spared = false; s.turns.shift(); s.dir = dir;
    s.was = null; if (s.grow > 0) s.grow--; else this.bodies[s.was = s.body.pop()!] = 0;
    s.body.unshift(to); this.bodies[to] = this.snakes.indexOf(s) + 1; s.at = this.tick;
    this.#eat(s, to); s.per = this.#per(s); s.next = this.tick + s.per;
  }
  /** 그 칸에 누구의 무엇이 있는지. 곧 비켜날 내 꼬리 끝은 없는 셈 친다 */
  #hit(s: State, cell: number): { of: State; head: boolean; tail: boolean } | null {
    const who = this.bodies[cell]; if (!who) return null; const of = this.snakes[who - 1], i = of.body.indexOf(cell);
    if (of === s) return i === s.body.length - 1 && !s.grow ? null : { of, head: false, tail: false };
    return { of, head: i === 0, tail: i >= this.tailFrom(of) };
  }
  #eat(s: State, cell: number) {
    const what = this.things[cell]; if (!what) return; this.things[cell] = 0;
    if (what === FOOD) { s.grow++; s.score += P.points.food; this.#tell({ type: 'eat', seat: s.seat }); return; }
    const kept = s.held === null; if (kept) { s.held = what as Trick; s.since = this.tick; } this.#tell({ type: 'got', seat: s.seat, what: what as Trick, kept });
  }
  /** 갖고 있는 것을 쓴다. 쓴 사람만 빼고 모두 걸린다 */
  #use(s: State) {
    const what = s.held; if (!what) return; s.held = null; this.#changed = true; const key = what === INK ? 'ink' : what === ICE ? 'ice' : 'flip';
    for (const o of this.snakes) if (o !== s && o.alive) o[key] = this.tick + P.last[key]; this.#tell({ type: 'trick', seat: s.seat, what });
  }
  #pop(s: State, by: State | null) {
    s.body.forEach((c, i) => { this.bodies[c] = 0; if (i % P.dropEvery === 0 && !this.things[c]) this.things[c] = FOOD; });
    s.last = s.body.length; if (this.#set.mode === 'death') s.out = this.tick;
    Object.assign(s, { alive: false, body: [], grow: 0, was: null, turns: [], spared: false, held: null, ink: 0, ice: 0, flip: 0, back: this.tick + P.backAfter }); if (by) { by.catches++; by.score += P.points.catch; }
    this.#tell({ type: 'pop', seat: s.seat, by: by?.seat ?? null });
  }
  /** 다른 뱀에게서 가장 먼 빈 줄에 놓는다. 앞이 트여 있어야 한다 */
  #place(s: State, wait: number, clear = 4): boolean {
    let best: { body: number[]; dir: Dir; far: number; line: number[] } | null = null; const heads = this.snakes.filter(o => o.alive).map(o => o.body[0]), xy = (c: number) => [c % this.w, Math.floor(c / this.w)];
    for (let k = 0; k < 60; k++) {
      const cell = Math.floor(this.#random() * this.bodies.length), dir = Math.floor(this.#random() * 4) as Dir, line = [cell]; let c = cell;
      for (let i = 0; i < clear && c >= 0; i++) { c = this.beside(c, dir); line.push(c); } c = cell; const body = [cell]; for (let i = 1; i < P.length && c >= 0; i++) { c = this.beside(c, (dir + 2) % 4); body.push(c); }
      if ([...line, ...body].some(x => x < 0 || this.bodies[x] || this.#lanes.has(x))) continue;
      const [x, y] = xy(cell), far = Math.min(99, ...heads.map(h => Math.abs(xy(h)[0] - x) + Math.abs(xy(h)[1] - y))); if (!best || far > best.far) best = { body, dir, far, line };
    }
    if (!best) return false; if (clear > 4) for (const c of best.line) this.#lanes.add(c); // 시작할 때는 서로의 앞길에도 놓지 않는다
    for (const c of best.body) this.bodies[c] = this.snakes.indexOf(s) + 1;
    Object.assign(s, { alive: true, body: best.body, dir: best.dir, at: this.tick, per: P.per[this.#set.speed], next: this.tick + wait + P.per[this.#set.speed], was: null }); return true;
  }
  #free(): number { for (let k = 0; k < 80; k++) { const c = Math.floor(this.#random() * this.things.length); if (!this.things[c] && !this.bodies[c] && this.#depth(c) >= this.#shut && !this.closing(c)) return c; } return -1; }
  #feed() { let n = 0; for (const t of this.things) if (t === FOOD) n++; for (; n < P.food(this.snakes.length); n++) { const c = this.#free(); if (c < 0) return; this.things[c] = FOOD; this.#changed = true; } }
  #dropTrick() {
    this.#trickAt = this.tick + this.#between(P.trickEvery); const all = ([[INK, this.#set.ink], [ICE, this.#set.ice], [FLIP, this.#set.flip]] as const).filter(x => x[1]).map(x => x[0]);
    if (!all.length || this.things.reduce((n, t) => n + (t > FOOD ? 1 : 0), 0) >= P.tricksAtOnce) return; const c = this.#free(); if (c >= 0) { this.things[c] = all[Math.floor(this.#random() * all.length)]; this.#changed = true; }
  }

  scores(): Score[] {
    const by = ahead(this.#set.mode), list = this.snakes.map(s => ({ seat: s.seat, score: s.score, len: s.out === null ? s.body.length : s.last, catches: s.catches, out: s.out, place: 0 })).sort(by);
    list.forEach((r, i) => { r.place = i && by(list[i - 1], r) === 0 ? list[i - 1].place : i + 1; }); return list.map(({ out, ...r }) => ({ ...r, lasted: Math.floor((out ?? Math.min(this.tick, this.#end)) / P.hz), alive: out === null }));
  }
  outcome(): Outcome | null { return this.tick >= this.#end + P.endFor ? { mode: this.#set.mode, rows: this.scores() } : null; }
  frame(): Frame {
    const things: Frame['things'] = []; this.things.forEach((t, c) => { if (t) things.push([c, t]); });
    return {
      t: this.tick, w: this.w, h: this.h, left: this.#set.mode === 'score' ? Math.max(0, this.#end - this.tick) : null, shut: this.#shut, soon: this.#soon, over: this.tick >= this.#end, things, events: this.#events.filter(e => this.tick - e.at <= P.eventsFor),
      snakes: this.snakes.map((s): Snake => ({
        seat: s.seat, alive: s.alive, away: s.away, len: s.body.length, catches: s.catches, score: s.score, out: s.out, head: s.body[0] ?? 0, path: s.body.slice(1).map((c, i) => this.#way(s.body[i], c)).join(''),
        dir: s.dir, at: s.at, per: s.per, was: s.was, held: s.held, ink: s.ink, ice: s.ice, flip: s.flip, back: s.back,
      })),
    };
  }
  #way(from: number, to: number) { return [0, 1, 2, 3].find(d => this.beside(from, d) === to)!; }
}
export type { State };
