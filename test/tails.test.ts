// 꼬리잡기의 규칙. 뱀을 원하는 곳에 놓고 한 칸씩 움직여 본다.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tails } from '../src/games/arcade/tails/logic.ts';
import { policy } from '../src/games/arcade/tails/policy.ts';
import { World, type State } from '../src/games/arcade/tails/world.ts';
import type { Dir, Happened, Settings } from '../src/games/arcade/tails/contracts.ts';
import { seeded } from './oracle.ts';

const PER = policy.per.mid;
/** 먹이도 아이템도 없는 판에 뱀을 놓는다. body는 머리부터 [x, y] */
function board(list: { body: [number, number][]; dir: Dir }[], settings: Partial<Settings> = {}) {
  const w = new World(list.map((_, seat) => ({ seat, brain: null })), { ...tails.settings, mode: 'score', ink: false, ice: false, flip: false, ...settings }, seeded(5)); w.bodies.fill(0);
  const clear = () => w.things.fill(0); clear(); list.forEach(({ body, dir }, i) => { const s = w.snakes[i]; s.body = body.map(([x, y]) => y * w.w + x); s.dir = dir; s.next = PER; s.at = 0; for (const c of s.body) w.bodies[c] = i + 1; });
  const log: Happened[] = [], seen = new Set<number>(), go = (cells = 1, keep = false) => { for (let i = 0; i < cells * PER; i++) { w.step(); for (const e of w.frame().events) if (!seen.has(e.id)) { seen.add(e.id); log.push(e); } if (!keep) clear(); same(w); } }; return { w, s: w.snakes, go, log, at: (x: number, y: number) => y * w.w + x };
}
/** 화면의 그쪽을 보게 한다. 뒤로는 못 돈다 */
function face(w: World, seat: number, dir: Dir) { const s = w.snakes[seat], d = (dir - (s.turns.at(-1) ?? s.dir) + 4) % 4; if (d % 2) w.input(seat, { turn: d === 1 ? 1 : -1 }); }
/** 칸에 적힌 주인과 몸이 언제나 같아야 한다 */
function same(w: World) { const want = new Uint8Array(w.bodies.length); w.snakes.forEach((s, i) => { for (const c of s.body) { assert.equal(want[c], 0, '몸이 겹쳤다'); want[c] = i + 1; } }); assert.deepEqual(w.bodies, want); }
const row = (x: number, y: number, n: number): [number, number][] => Array.from({ length: n }, (_, i) => [x - i, y]), len = (s: State) => s.body.length;

test('꺾고, 먹으면 길어지고, 뒤로는 못 간다', () => {
  const { w, s, go, at } = board([{ body: row(6, 5, 5), dir: 1 }, { body: row(6, 15, 5), dir: 1 }]); go(); assert.equal(s[0].body[0], at(7, 5)); face(w, 0, 3); go(); assert.equal(s[0].body[0], at(8, 5)); face(w, 0, 2); face(w, 0, 3); go(2); assert.equal(s[0].body[0], at(7, 6), '두 번 이어 꺾기');
  w.things[at(6, 6)] = 1; go(1, true); w.things.fill(0); go(2); assert.equal(len(s[0]), 6); assert.equal(len(s[1]), 5);
});
test('꺾기는 가던 방향을 기준으로 하고, 빨리 두 번 누르면 되돌아간다', () => {
  for (const dir of [0, 1, 2, 3] as Dir[]) for (const turn of [-1, 1] as const) { const back = [[0, 1], [-1, 0], [0, -1], [1, 0]][dir], one = Array.from({ length: 5 }, (_, i) => [7 + back[0] * i, 8 + back[1] * i] as [number, number]), g = board([{ body: one, dir }, { body: row(6, 19, 5), dir: 1 }]); g.w.input(0, { turn }); g.go(); assert.equal(g.s[0].dir, (dir + turn + 4) % 4); g.w.input(0, { turn }); g.w.input(0, { turn: -turn as 1 | -1 }); g.go(2); assert.equal(g.s[0].dir, (dir + turn + 4) % 4); }
  const u = board([{ body: row(6, 5, 5), dir: 1 }, { body: row(6, 19, 5), dir: 1 }]); for (let i = 0; i < 5; i++) u.w.input(0, { turn: 1 }); u.go(2); assert.equal(u.s[0].dir, 3, '세 번째부터는 받지 않는다'); assert.ok(u.s[0].alive);
  const f = board([{ body: row(6, 5, 5), dir: 1 }, { body: row(6, 19, 5), dir: 1 }]); f.s[0].flip = 99; f.w.input(0, { turn: 1 }); f.go(); assert.equal(f.s[0].dir, 0, '거꾸로에 걸리면 반대로 꺾인다');
});
test('박기 직전에 한 칸 갈 시간을 더 주고, 그래도 안 꺾으면 터져서 먹이가 되고 다시 나온다', () => {
  const { w, s, go, log, at } = board([{ body: row(13, 5, 5), dir: 1 }, { body: row(6, 15, 5), dir: 1 }]); go(); assert.equal(s[0].body[0], at(14, 5)); go(); assert.ok(s[0].alive && s[0].spared, '봐주는 중'); face(w, 0, 0); go(); assert.ok(s[0].alive); assert.equal(s[0].body[0], at(14, 4));
  face(w, 0, 1); go(1); assert.ok(s[0].alive, '벽 쪽으로 잘못 꺾은 것은 없던 일로 한다'); let food = 0; for (let i = 0; i < PER * 9 && s[0].alive; i++) { w.step(); food = w.things.reduce((a, b) => a + b, 0); } assert.ok(!s[0].alive && food >= 3); go(0); assert.deepEqual(w.frame().events.filter(e => e.type === 'pop').map(e => [e.seat, 'by' in e && e.by]), [[0, null]]); void log;
  for (let i = 0; i < policy.backAfter + 5 && !s[0].alive; i++) { w.step(); w.things.fill(0); } assert.ok(s[0].alive); assert.equal(len(s[0]), policy.length);
});
test('남의 몸에 박으면 그 사람이 잡은 것이다', () => {
  const wall: [number, number][] = Array.from({ length: 12 }, (_, i) => [8, 2 + i]), { s, go, log } = board([{ body: row(6, 5, 5), dir: 1 }, { body: wall, dir: 0 }]); go(4); assert.ok(!s[0].alive || log.some(e => e.type === 'pop')); const e = log.find(e => e.type === 'pop')!; assert.deepEqual([e.seat, e.type === 'pop' && e.by], [0, 1]); assert.equal(s[1].catches, 1);
});
test('꼬리 끝 세 칸을 물면 뺏고, 꺼 두면 박은 것이다', () => {
  const list = [{ body: row(6, 10, 5), dir: 1 as Dir }, { body: Array.from({ length: 9 }, (_, i) => [8, 5 + i] as [number, number]), dir: 0 as Dir }]; let g = board(list); g.go(4); // 닿을 때쯤 꼬리 끝이 지나간다
  assert.ok(g.s[0].alive); const e = g.log.find(e => e.type === 'bite'); assert.ok(e && e.type === 'bite' && e.from === 1 && e.n === 3, JSON.stringify(g.log)); assert.equal(len(g.s[1]), 6); g.go(4); assert.equal(len(g.s[0]), 8);
  g = board(list, { bite: false }); g.go(4); assert.ok(g.log.some(e => e.type === 'pop' && e.seat === 0)); assert.equal(len(g.s[1]), 9);
});
test('머리끼리 부딪히면 짧은 쪽이, 같으면 둘 다 터진다', () => {
  const face = (a: number, b: number) => board([{ body: row(5, 5, a), dir: 1 }, { body: Array.from({ length: b }, (_, i) => [8 + i, 5] as [number, number]), dir: 3 }]); let g = face(5, 5); g.go(4); assert.equal(g.log.filter(e => e.type === 'pop').length, 2); g = face(6, 5); g.go(4); assert.deepEqual(g.log.filter(e => e.type === 'pop').map(e => e.seat), [1]); assert.equal(g.s[0].catches, 1);
});
test('점수 내기: 먹이, 꼬리, 잡기로 점수를 모으고 터져도 점수는 남는다', () => {
  const g = board([{ body: row(6, 5, 5), dir: 1 }, { body: row(6, 15, 5), dir: 1 }]); g.w.things[g.at(7, 5)] = 1; g.go(1, true); assert.equal(g.s[0].score, policy.points.food); g.w.things.fill(0); g.go(12); assert.ok(g.log.some(e => e.type === 'pop' && e.seat === 0)); assert.equal(g.s[0].score, policy.points.food); assert.equal(g.s[0].out, null);
  const wall: [number, number][] = Array.from({ length: 12 }, (_, i) => [8, 2 + i]), k = board([{ body: row(6, 5, 5), dir: 1 }, { body: wall, dir: 0 }]); k.go(4); assert.equal(k.s[1].score, policy.points.catch); const rows = k.w.scores(); assert.deepEqual([rows[0].seat, rows[0].place, rows[1].place], [1, 1, 2]);
});
test('데스매치: 박으면 다시 나오지 않고, 하나 남으면 끝나며, 늦게 탈락할수록 앞선다', () => {
  const g = board([{ body: row(12, 5, 5), dir: 1 }, { body: row(4, 10, 5), dir: 1 }, { body: row(9, 15, 5), dir: 1 }], { mode: 'death' }); for (let i = 0; i < 40 && !g.w.outcome(); i++) g.go(); const o = g.w.outcome()!; assert.equal(o.mode, 'death'); assert.deepEqual(o.rows.map(r => [r.seat, r.place]), [[1, 1], [2, 2], [0, 3]]); assert.ok(g.s[1].alive && !g.s[0].alive); assert.ok(o.rows[2].lasted <= o.rows[1].lasted);
  const face = board([{ body: row(5, 5, 5), dir: 1 }, { body: Array.from({ length: 5 }, (_, i) => [8 + i, 5] as [number, number]), dir: 3 }], { mode: 'death' }); for (let i = 0; i < 20 && !face.w.outcome(); i++) face.go(); assert.deepEqual(face.w.outcome()!.rows.map(r => r.place), [1, 1], '함께 터지면 비긴다');
});
test('데스매치는 조심하는 사람만 남아도 벽이 좁혀 와서 끝나고, 사람이 다 탈락하면 빨리 끝난다', () => {
  // 사람 둘이 구석에서 네모로 돌기만 한다. 벽이 없으면 영원히 안 끝난다
  const g = board([{ body: row(6, 5, 3), dir: 1 }, { body: row(6, 14, 3), dir: 1 }], { mode: 'death' }); let steps = 0; for (; !g.w.outcome(); steps++) { assert.ok(steps < policy.hz * 180, '끝나지 않는다'); for (const s of g.s) if (s.alive && s.at === g.w.tick) face(g.w, s.seat, ((s.dir + 1) % 4) as Dir); g.w.step(); g.w.things.fill(0); same(g.w); }
  assert.ok(steps > policy.shut.after, '벽이 오기 전에는 안 끝난다'); assert.ok(g.w.frame().shut > 0);
  for (let k = 0; k < 30; k++) { // 사람은 시작하자마자 벽에 박고, AI끼리 남는다
    const r = seeded(k + 1), bots = tails.brains(Array.from({ length: 7 }, () => 'high'), r), w = new World([{ seat: 0, brain: null }, ...bots.map((brain, i) => ({ seat: i + 1, brain }))], { ...tails.settings, mode: 'death' }, r); let out = 0; while (!w.outcome()) { w.step(); same(w); if (!out && !w.snakes[0].alive) out = w.tick; } assert.ok(w.tick - out < policy.hz * 25, `${(w.tick - out) / policy.hz}초를 더 기다린다`); for (const [c] of w.frame().things) assert.ok(w.beside(c, 0) >= 0 || w.beside(c, 2) >= 0);
  }
});
test('아이템은 하나만 갖고, 쓸 때 나만 빼고 모두에게 걸리고, 시간이 지나면 풀린다', () => {
  const at3 = [{ body: row(6, 5, 5), dir: 1 as Dir }, { body: row(6, 10, 5), dir: 1 as Dir }, { body: row(6, 15, 5), dir: 1 as Dir }], off = (g: ReturnType<typeof board>) => g.s.every(s => s.ink + s.ice + s.flip === 0); for (const [kind, key] of [[2, 'ink'], [3, 'ice'], [4, 'flip']] as const) {
    const g = board(at3), other = kind === 2 ? 3 : 2, { length } = g.s[0].body; g.w.input(0, { use: true }); g.go(0); assert.ok(off(g), '없으면 못 쓴다'); g.w.things[g.at(7, 5)] = kind; g.w.things[g.at(8, 5)] = other; g.go(1, true); assert.equal(g.s[0].held, kind); assert.ok(off(g), '먹기만 해서는 안 걸린다'); g.go(1, true); assert.equal(g.s[0].held, kind, '갖고 있던 것이 남는다'); assert.equal(g.w.things[g.at(8, 5)], 0, '새것은 사라진다'); assert.deepEqual(g.log.filter(e => e.type === 'got').map(e => e.type === 'got' && e.kept), [true, false]); g.w.things.fill(0); assert.ok(g.s[0].body.length >= length);
    g.w.input(0, { use: true }); g.w.input(0, { use: true }); assert.equal(g.s[0].held, null); assert.equal(g.s[0][key], 0); assert.ok(g.s[1][key] > g.w.tick && g.s[2][key] > g.w.tick); g.go(1); assert.equal(g.log.filter(e => e.type === 'trick').length, 1);
    if (key === 'flip') { face(g.w, 1, 0); face(g.w, 0, 0); g.go(); assert.equal(g.s[1].dir, 2); assert.equal(g.s[0].dir, 0); }
    if (key === 'ice') { const x = g.s.map(s => s.body[0]); g.go(3); assert.ok(g.s[0].body[0] - x[0] > g.s[1].body[0] - x[1]); }
  }
  const g = board([{ body: row(12, 5, 5), dir: 1 }, at3[1]]); g.s[0].held = 2; g.go(6); assert.ok(g.log.some(e => e.type === 'pop' && e.seat === 0)); assert.equal(g.s[0].held, null, '터지면 없어진다');
});
test('AI도 아이템을 갖고 있다가 쓴다. 잘하는 AI는 때를 기다리고, 자리를 비운 사람의 것은 쓰지 않는다', () => {
  const held: Record<string, number[]> = { low: [], high: [] }; for (const l of ['low', 'high'] as const) for (let k = 0; k < 6; k++) {
    const r = seeded(k + 3), bots = tails.brains(Array.from({ length: 4 }, () => l), r), w = new World([...bots.map((brain, seat) => ({ seat, brain })), { seat: 4, brain: null }], { ...tails.settings, mode: 'score' }, r), since = new Map<number, number>(), seen = new Set<number>(); w.away(4, true);
    while (!w.outcome()) { w.step(); for (const e of w.frame().events) if (!seen.has(e.id)) { seen.add(e.id); if (e.type === 'got' && e.kept) since.set(e.seat, e.at); if (e.type === 'trick') { assert.notEqual(e.seat, 4); held[l].push(e.at - since.get(e.seat)!); } } }
  }
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length; assert.ok(held.low.length > 20 && held.high.length > 20, `${held.low.length} ${held.high.length}`); assert.ok(held.high.every(x => x < policy.holdFor + 60)); assert.ok(new Set(held.high).size > 5, '때를 고른다'); assert.ok(mean(held.high) > 5, String(mean(held.high)));
});
test('시작할 때는 앞이 트여 있어서, 아무것도 안 해도 1초 넘게 버틴다', () => { for (let k = 0; k < 40; k++) { const n = 2 + k % 7, w = new World(Array.from({ length: n }, (_, seat) => ({ seat, brain: null })), { ...tails.settings, mode: 'death' }, seeded(k + 1)); for (let i = 0; i < policy.hz * 1.2; i++) w.step(); assert.ok(w.snakes.filter(s => s.alive).length >= n - 1, `${n}명`); } });
test('끈 방해는 나오지 않고, 한 판이 끝까지 돌며, 잘하는 AI가 더 자주 이긴다', () => {
  const L = ['low', 'mid', 'high'] as const; for (const mode of ['death', 'score'] as const) { const wins = { low: 0, mid: 0, high: 0 }; for (let k = 0; k < (mode === 'death' ? 72 : 36); k++) { // 데스매치는 한 번에 갈려서 운이 크다
    const r = seeded(k + 1), n = k % 2 ? 6 : 3, set = k % 3 ? { ...tails.settings, mode } : { ...tails.settings, mode, seconds: 60, ink: false, flip: false, bite: false }, bots = tails.brains(Array.from({ length: n }, (_, i) => L[i % 3]), r), w = new World([...bots.map((brain, seat) => ({ seat, brain })), { seat: n, brain: null }], set, r); w.away(n, true); // 자리를 비운 사람 하나. 사람이 없으면 벽이 서두른다
    const kinds = new Set<number>(), seen = new Set<string>();
    while (!w.outcome()) { w.step(); if (w.tick % 3 === 0) { same(w); const f = w.frame(); for (const [, t] of f.things) kinds.add(t); for (const e of f.events) seen.add(e.type); for (const s of f.snakes) if (s.alive) assert.equal(s.path.length, s.len - 1); } }
    if (k % 3) assert.ok(mode === 'death' || seen.has('bite')); else assert.deepEqual([[...kinds].filter(t => t === 2 || t === 4), seen.has('bite')], [[], false]); if (k % 3) for (const x of w.outcome()!.rows) if (x.place === 1 && x.seat < n) wins[L[x.seat % 3]]++;
  }
  assert.ok(mode === 'death' ? wins.high > wins.low : wins.high > wins.mid && wins.mid >= wins.low && wins.high > wins.low * 2, mode + JSON.stringify(wins)); }
});
