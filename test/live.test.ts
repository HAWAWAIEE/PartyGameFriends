// 실시간 게임이 함께 쓰는 부분: 방장 쪽에서 세계를 돌리는 것과, 화면 쪽에서 장면을 고르게 트는 것
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { games } from '../src/app/games.ts';
import { liveParts, type GameLogic, type LiveDown, type LiveUp, type ServerMessage } from '../src/core/contracts/index.ts';
import { farShelf, screensIn } from '../src/core/client/setup.ts';
import { groups } from '../src/app/screens.ts';
import { LiveLink } from '../src/core/client/live.ts';
import { memoryRoom } from '../src/core/host/index.ts';
import { policy } from '../src/core/policy/index.ts';
import { seeded } from './oracle.ts';

const P = policy.live, HZ = 20;
interface Mark { seat: number; n: number }
/** 누른 수를 세기만 하는 게임. 100칸이면 끝난다 */
const count: GameLogic = {
  ...liveParts, id: 'count', v: 1, seats: { min: 1, max: 8, usual: 2 }, settings: {}, schema: { settings: z.object({}), action: z.never(), table: z.object({ rounds: z.number() }) },
  live: { hz: HZ, input: z.object({ n: z.number() }), begin: () => { let t = 0; const got: Mark[] = [], away: [number, boolean, number][] = []; return { input: (seat, i) => { got.push({ seat, n: (i as { n: number }).n }); }, away: (s, y) => { away.push([s, y, t]); }, step: () => ++t > 0, frame: () => ({ t, got, away }), outcome: () => t >= 100 ? { t } : null }; } },
  open: () => ({ rounds: 0 }), sit() {}, leave() {}, settle(t) { t.rounds++; }, view: ({ round }) => ({ end: round?.outcome ?? null }), results: t => t.rounds ? t : null, brains: l => l.map(() => ({})),
};
class Host {
  time = 5_000_000; text: string | null = null; room = this.boot();
  boot() { return memoryRoom({ games: [count], shelf: { get: () => this.text, set: t => { this.text = t; } }, random: seeded(3), now: () => this.time, timers: false }); }
  /** ms를 조금씩 보낸다. each는 그때마다 */
  async run(ms: number, each: () => unknown = () => {}, step = 16) { for (let t = 0; t < ms; t += step) { this.time += step; this.room.advance(); await each(); } await new Promise(r => setImmediate(r)); }
}
type Frame = { t: number; got: Mark[]; away: [number, boolean, number][] };
class Eye {
  got: ServerMessage[] = []; conn; constructor(h: Host) { this.conn = h.room.connect(m => this.got.push(m)); }
  say(x: object) { return this.conn.send(JSON.stringify(x)); } join(l: object, device = 'x'.repeat(20)) { return this.say({ type: 'join', v: 2, ...l, device }); }
  get live() { return this.got.findLast(m => m.type === 'live') as LiveDown<Frame>; } get lives() { return this.got.filter(m => m.type === 'live') as LiveDown<Frame>[]; } get view() { return this.got.findLast(m => m.type === 'view') as Extract<ServerMessage, { type: 'view' }>; }
  up(n: number, i: object[], off = false) { return this.say({ type: 'live', run: this.live.run, n, i, off } satisfies LiveUp); }
}
async function start(size = 1) {
  const h = new Host(), link = await h.room.host.create({ roomId: 'r', name: '방장', game: 'count', settings: {}, size, levels: ['mid'] }), a = new Eye(h); await a.join(link); const deal = async () => { h.time = Math.max(h.time, h.room.wakeTime()!); await h.room.host.onWake(); }; await deal(); assert.equal(a.view.room.phase, 'playing'); return { h, a, link, deal };
}

test('세고 나서 정한 빠르기로 움직이고, 끝나면 방에 결과를 넘긴다', async () => {
  const { h, a, deal } = await start(); assert.equal(a.live.hold, P.startMs); assert.equal(a.view.room.turn!.live, true); assert.equal(a.view.room.turn!.deadline, null); const beat = () => h.time % 10 < 16 && a.up(1, []);
  await h.run(P.startMs - 100, beat); assert.equal(a.live.tick, 0); await h.run(1100, beat); assert.ok(Math.abs(a.live.tick - HZ) <= 1, String(a.live.tick));
  const from = a.lives.length; await h.run(1000, beat); const n = a.lives.length - from; assert.ok(n >= 15 && n <= 1000 / P.sendMs + 1, `1초에 ${n}번`);
  await h.run(4000, beat); assert.equal(a.view.room.phase, 'result'); assert.deepEqual(a.view.view, { end: { t: 100 } }); const last = a.live.run, end = a.lives.length; await h.run(500); assert.equal(a.lives.length, end, '끝난 뒤에는 보내지 않는다'); await a.say({ type: 'next' }); if ((a.view.room.phase as string) !== 'playing') await deal(); assert.notEqual(a.live.run, last); assert.equal(a.live.tick, 0);
});
test('누른 것은 사라지거나 겹쳐 와도 순서대로 한 번씩만 들어간다', async () => {
  const { h, a } = await start(); await h.run(P.startMs + 50); await a.up(1, [{ n: 1 }, { n: 2 }]); await a.up(1, [{ n: 1 }, { n: 2 }, { n: 3 }]); await a.up(5, [{ n: 5 }]); await a.up(4, [{ bad: 1 }, { n: 5 }]); await a.say({ type: 'live', run: 1, n: 6, i: [{ n: 9 }], off: false });
  await h.run(100); assert.deepEqual(a.live.data.got.map(x => x.n), [1, 2, 3, 5]); assert.equal(a.live.ack, 5);
  for (let i = 0; i < 300; i++) await a.up(6 + i, [{ n: 6 + i }]); await h.run(60); assert.ok(a.live.ack <= 5 + P.perSec, '너무 많이 오면 버린다'); assert.equal(a.view.room.phase, 'playing');
});
test('화면을 떠나면 AI가 맡고, 돌아오면 돌려받는다. 모두 떠나면 멈춘다', async () => {
  const { h, a, link } = await start(2); await a.say({ type: 'host', action: { do: 'invite', name: '지훈' } }); const got = a.got.findLast(m => m.type === 'invited') as { member: string; secret: string }, b = new Eye(h); await b.join({ member: got.member, secret: got.secret }, 'b'.repeat(20)); assert.ok(b.live, '구경하는 사람도 본다');
  let on = true; const all = () => Promise.all([a.up(1, []), on ? b.up(1, []) : 0]); await h.run(P.startMs + 6000, all); await a.say({ type: 'next' }); await b.say({ type: 'next' }); assert.equal(a.view.room.phase, 'playing'); assert.equal(b.view.room.dealt.length, 2); const seat = b.view.room.me!;
  await h.run(P.startMs + 500, all); on = false; await h.run(P.awayMs + 300, all); assert.deepEqual(a.live.data.away.map(x => x.slice(0, 2)), [[seat, true]]); const t = a.live.tick; await h.run(500, all); assert.ok(a.live.tick > t, '남은 사람은 계속한다');
  on = true; await h.run(200, all); assert.deepEqual(a.live.data.away.at(-1)!.slice(0, 2), [seat, false]);
  // 둘 다 메뉴를 열면 멈추고, 한 사람이라도 닫으면 세고 나서 이어진다
  await a.up(1, [], true); await b.up(1, [], true); await h.run(300, () => Promise.all([a.up(1, [], true), b.up(1, [], true)])); const at = a.live; assert.ok(at.wait && at.hold > 0); await h.run(3000, () => Promise.all([a.up(1, [], true), b.up(1, [], true)])); assert.equal(a.live.tick, at.tick);
  await h.run(P.resumeMs - 200, all); assert.equal(a.live.tick, at.tick); assert.ok(!a.live.wait); await h.run(700, all); assert.ok(a.live.tick > at.tick); void link;
});
test('방장 폰이 잠들었다 깨면 따라잡지 않고, 세고 나서 이어 간다', async () => {
  const { h, a } = await start(), beat = () => a.up(1, []); await h.run(P.startMs + 1000, beat); const t = a.live.tick; h.time += 60_000; await a.up(1, []); await h.run(100, beat); assert.ok(a.live.tick <= t + 1); assert.ok(a.live.hold > 0); await h.run(P.resumeMs + 500, beat); assert.ok(a.live.tick > t + 3 && a.live.tick < t + 20);
  h.room.pause(true); assert.ok(a.live.hold >= 0); await h.run(400, beat); assert.ok(a.live.wait); const s = a.live.tick; await h.run(5000, beat); assert.equal(a.live.tick, s); h.room.pause(false); await h.run(P.resumeMs + 300, beat); assert.ok(a.live.tick > s);
});
test('방장이 페이지를 다시 열면 그 판을 처음부터 하고, 멀리 하는 방에는 실시간 게임이 없다', async () => {
  const { h, a, link } = await start(); await h.run(P.startMs + 1000, () => a.up(1, [])); const old = a.live.run, no = a.view.room.round; h.room.stop(); h.room = h.boot(); const b = new Eye(h); await b.join(link); assert.equal(b.view.room.round, no); assert.notEqual(b.live.run, old); assert.equal(b.live.tick, 0);
  const far = screensIn(farShelf({ groups, logics: games })).map(g => g.id); assert.deepEqual(far, games.filter(g => !g.live).map(g => g.id)); assert.ok(far.length >= 3 && far.length < games.length);
});

// ---------- 화면 쪽 ----------
test('들쭉날쭉 와도 고르게 틀고, 사라진 것은 다시 보낸다', () => {
  for (const [name, delay, loss] of [['좋은 와이파이', 4, 0], ['보통', 40, .03], ['나쁜 와이파이', 110, .2]] as const) {
    const r = seeded(11), ups: LiveUp[] = []; let time = 1000; const link = new LiveLink(m => { if (r() >= loss) ups.push(m); }, () => time); link.start(30);
    const line: { at: number; m: LiveDown }[] = []; let ack = 0; const got: number[] = []; let drawn = -1, worst = 0, behind = 0, n = 0, back = 0, press = 0;
    for (let ms = 0; ms < 20_000; ms += 1) {
      time = 1000 + ms; if (ms % 50 === 0 && r() >= loss) line.push({ at: ms + 2 + r() * delay, m: { type: 'live', run: 7, tick: Math.floor(ms * 30 / 1000), hold: 0, wait: false, ack, data: ms } });
      for (let i = line.length - 1; i >= 0; i--) if (line[i].at <= ms) link.got(line.splice(i, 1)[0].m);
      if (ms % 700 === 300) link.press({ n: ++press });
      for (const u of ups.splice(0)) u.i.forEach((x, k) => { if (u.n + k === ack + 1) { ack++; got.push((x as { n: number }).n); } });
      if (ms > 3000 && ms % 16 === 0) { const s = link.now<number>()!, real = ms * 30 / 1000; if (drawn >= 0) { const step = s.tick - drawn; if (step < 0) back++; worst = Math.max(worst, Math.abs(step - .48)); } drawn = s.tick; behind += real - s.tick; n++; }
    }
    link.stop(); assert.equal(back, 0, name + ': 뒤로 가지 않는다'); assert.ok(worst < .06, `${name}: 한 번에 ${worst}칸 튄다`); assert.ok(behind / n * 33 < delay + 45, `${name}: ${(behind / n * 33).toFixed()}ms 늦다`); assert.ok(got.length >= press - 1 && got.every((x, i) => x === i + 1), `${name}: ${got.length}/${press}`);
  }
});
test('멈췄다 이어지면 시각도 이어지고, 지난 판의 장면은 버린다', () => {
  let time = 0; const link = new LiveLink(() => {}, () => time); link.start(30); const m = (run: number, tick: number, hold = 0): LiveDown => ({ type: 'live', run, tick, hold, wait: false, ack: 0, data: `${run}.${tick}` }); assert.equal(link.now(), null);
  link.got(m(1, 0, 3000)); time = 1000; assert.equal(link.now()!.hold, 2000); time = 3000; link.got(m(1, 1)); time = 3034; link.got(m(1, 2)); assert.ok(link.now()!.tick >= 1 && !link.now()!.hold); link.got(m(1, 2, 2500)); assert.equal(link.now()!.tick, 2); time = 9000; link.got(m(1, 3)); assert.ok(Math.abs(link.now()!.tick - 3) < 1); link.got(m(2, 0, 3000)); link.got(m(1, 9)); assert.equal(link.now()!.data, '2.0'); time = 20_000; assert.equal(link.now()!.wait, true); link.stop();
});
