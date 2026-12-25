// 어떤 게임이든 규격을 지키는지. 등록된 게임 모두에 똑같이 돌린다. 게임을 더하면 저절로 시험 대상이 된다.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { games } from '../src/app/games.ts';
import { groups } from '../src/app/screens.ts';
import { IllegalAction, type GameLogic, type Kinds, type LiveWorld, type Round, type Seat, type ServerMessage } from '../src/core/contracts/index.ts';
import type { PokerView } from '../src/games/card/poker/contracts.ts';
import type { OldMaidView } from '../src/games/card/oldmaid/contracts.ts';
import { seeded } from './oracle.ts';
import { Player, Table, type Screen } from './table.ts';

/** 실시간 게임: 판의 앞뒤는 다른 게임과 같고, 가운데만 세계가 대신한다 */
function liveSpec(g: GameLogic) {
  assert.ok(g.live!.hz >= 10 && g.live!.hz <= 60);
  for (let k = 0; k < 16; k++) {
    const n = g.seats.min + k % (g.seats.max - g.seats.min + 1), run = (watch: boolean) => {
      const r = seeded(k + 1), bots = g.brains(Array.from({ length: n }, (_, i) => (['low', 'mid', 'high'] as const)[i % 3]), r), seats = Array.from({ length: n }, (_, i) => ({ ...who(i), bot: i % 2 ? { id: `p${i}`, name: '', level: 'mid' as const, brain: bots[i] } : null }));
      const w: LiveWorld = g.live!.begin({ seats, settings: g.settings, random: r }); let steps = 0, most = 0;
      for (; !w.outcome(); steps++) { assert.ok(steps < g.live!.hz * 900, '끝나지 않는 판'); w.step(); if (steps % 200 === 50) w.away(0, steps % 400 === 50); if (watch && steps % 25 === 0) { const f = w.frame(), raw = JSON.stringify(f); assert.deepEqual(JSON.parse(raw), f); most = Math.max(most, raw.length); } }
      if (watch) assert.ok(most < 8000, `장면 하나가 ${most}자면 와이파이에서 밀린다`); return { seats, outcome: w.outcome(), steps };
    };
    const a = run(true), b = run(false); assert.deepEqual(a, b, '같은 난수면 같은 판'); const r = seeded(9), table = g.open(); for (const w of a.seats) g.sit(table, w, w.bot, g.settings); assert.equal(g.results(table), null);
    let { round } = g.start(table, { no: 1, seats: a.seats, size: n, settings: g.settings, random: r }) as { round: Round }; assert.equal(round.turn()!.live, true); round = g.resume(JSON.parse(JSON.stringify(round.save())), r); assert.throws(() => round.act(0, {}), IllegalAction);
    round.finish!(JSON.parse(JSON.stringify(a.outcome))); assert.equal(round.turn(), null); round = g.resume(JSON.parse(JSON.stringify(round.save())), r); assert.equal(round.turn(), null);
    const view = g.view({ table, round, settings: g.settings, seats: a.seats, dealt: a.seats.map(s => s.seat), playing: false, me: { id: 'p0', seat: 0 }, person: true }); assert.deepEqual(JSON.parse(JSON.stringify(view)), view);
    g.settle(table, round, a.seats); assert.ok(g.schema.table.safeParse(JSON.parse(JSON.stringify(table))).success); assert.ok(g.results(table)); for (const w of a.seats) g.leave(table, w);
  }
  for (const bad of [null, {}, { dir: 9 }, 'x', [1]]) assert.ok(!g.live!.input.safeParse(bad).success);
}
const who = (seat: number) => ({ seat, id: `p${seat}`, name: `사람${seat}`, kind: 'human' as const });
for (const g of games) test(`규격: ${g.id}`, () => {
  assert.match(g.id, /^[a-z][a-z0-9]{1,23}$/); assert.ok(g.schema.settings.safeParse(g.settings).success); assert.ok(g.seats.min <= g.seats.usual && g.seats.usual <= g.seats.max);
  if (g.live) return liveSpec(g);
  for (let k = 0; k < 120; k++) {
    const r = seeded(k + 1), n = g.seats.min + k % (g.seats.max - g.seats.min + 1), table = g.open(), bots = g.brains(Array.from({ length: n }, (_, i) => (['low', 'mid', 'high'] as const)[i % 3]), r);
    const seats = Array.from({ length: n }, (_, i) => who(i)); for (const w of seats) g.sit(table, w, null, g.settings); assert.equal(g.results(table), null, '한 판도 안 했으면 결과가 없다');
    let { round, events } = g.start(table, { no: 1, seats, size: n, settings: g.settings, random: r }) as { round: Round; events: unknown[] }; const log = [...events];
    const seen = (seat: Seat) => { const t = round.turn(); return { t, room: { phase: 'playing', round: 1, game: g, settings: g.settings, next: { game: g.id, settings: g.settings, size: n }, turn: t && { seats: t.seats, also: t.also ?? [], no: 1, deadline: null }, dealt: seats.map(s => s.seat), me: seat, log,
      seats: seats.map(s => ({ ...s, offline: false, away: false, out: false, next: null })) } as unknown as Screen['room'], view: g.view({ table, round, settings: g.settings, seats, dealt: seats.map(s => s.seat), playing: true, me: { id: `p${seat}`, seat }, person: false }) }; };
    for (let step = 0; round.turn(); step++) {
      assert.ok(step < 3000, '끝나지 않는 판'); const t = round.turn()!, seat = t.seats[Math.floor(r() * t.seats.length)], saved = JSON.stringify(round.save());
      if (r() < .3) { round = g.resume(JSON.parse(saved), r); assert.equal(JSON.stringify(round.save()), saved, '저장했다 되살려도 같다'); assert.deepEqual(round.turn(), t); }
      for (const s of round.alive()) assert.ok(seats.some(x => x.seat === s));
      const idle = seats.find(s => !t.seats.includes(s.seat) && !t.also?.includes(s.seat)); if (idle) assert.throws(() => round.act(idle.seat, round.giveUp(seat)), IllegalAction, '차례가 아닌 사람'); assert.equal(JSON.stringify(round.save()), saved, '거절한 행동은 아무것도 바꾸지 않는다');
      const { room, view } = seen(seat); assert.deepEqual(JSON.parse(JSON.stringify(view)), view, '화면은 JSON 그대로 오간다');
      const action = k % 4 ? g.decide(bots[seat], room, view, r) : round.giveUp(seat); assert.ok(g.schema.action.safeParse(action).success, JSON.stringify(action)); log.push(...round.act(seat, action).events);
      for (const s of t.also ?? []) if (round.turn()) { const x = g.reflex?.(bots[s], seen(s).room, seen(s).view, r); if (x) { assert.ok(x.afterMs >= 0 && g.schema.action.safeParse(x.action).success); try { round.act(s, x.action); } catch (e) { assert.ok(e instanceof IllegalAction); } } }
    }
    g.settle(table, round, seats); assert.ok(g.schema.table.safeParse(JSON.parse(JSON.stringify(table))).success); assert.ok(g.results(table)); for (const w of seats) g.leave(table, w);
  }
});

test('설정의 이름은 첫 화면이 쓰는 이름과 겹치지 않고, 고른 값이 그대로 남는다', () => {
  for (const s of groups.flatMap(g => g.games)) { const g = games.find(x => x.id === s.id)!; assert.equal(s.v, g.v); for (const f of s.fields) { assert.ok(!['mode', 'friends', 'near', 'far', 'game', 'size', 'levels', 'edit'].includes(f.key), `${s.id}.${f.key}`); for (const [k] of f.choices(g.settings)) { const set = f.set(g.settings, k); assert.ok(g.schema.settings.safeParse(set).success); assert.equal(f.get(set), k); } } }
});
test('방에서 게임을 바꿔도 사람과 자리는 그대로이고, 전적은 게임마다 이어진다', async () => {
  const t = new Table(61), { p } = await t.play('poker', { variant: 'holdem', small: 5, big: 10, buyIn: 1000 }, 6), f = new Player(t); await f.join(await p.invite('지훈')); const both = [p, f];
  const go = async (ok: () => boolean) => { for (let i = 0; i < 9000; i++) { if (ok()) return; for (let x; x = both.find(b => b.myTurn);) { const { game } = x.screen.room;
    const a = game.id === 'poker' ? (x.view.legal!.discard !== null ? { type: 'discard', cards: [] } : x.view.legal!.check ? { type: 'check' } : { type: 'fold' }) : game.id === 'oldmaid' ? { type: 'take', at: 0 } : { type: 'draw' }; await x.act(a); assert.notEqual(x.last('error')?.code, 'BAD_ACTION'); } if (ok()) return; await t.tick(); } throw new Error('오지 않음: ' + p.screen.room.game.id); };
  const rounds = (n: number) => { const at = t.state.round; return go(() => t.state.round >= at + n && t.state.phase === 'result'); };
  await rounds(3); const net = p.net, seat = f.screen.room.me; assert.ok(seat !== null);
  await p.host({ do: 'setGame', game: 'oldmaid' }); assert.equal(p.screen.room.game.id, 'poker', '결과를 보는 동안은 그대로'); assert.equal(p.screen.room.next.game, 'oldmaid'); await p.host({ do: 'setSize', size: 4 }); await rounds(3);
  assert.equal(p.screen.room.game.id, 'oldmaid'); assert.equal(p.screen.room.seats.length, 4); assert.equal(p.screen.room.seats[f.screen.room.me!]!.name, '지훈'); assert.equal(p.seen<OldMaidView>().record.rounds, 3);
  await p.host({ do: 'setSettings', settings: { small: 1 } }); await p.host({ do: 'setGame', game: 'nothere' }); assert.equal(p.last('error')!.code, 'BAD_MESSAGE');
  await p.host({ do: 'setGame', game: 'onecard' }); await p.host({ do: 'setSettings', settings: { hand: 9 } }); assert.equal(p.last('error')!.code, 'BAD_MESSAGE'); await rounds(2); assert.equal(p.screen.room.game.id, 'onecard');
  await p.host({ do: 'setGame', game: 'poker' }); await go(() => t.state.game === 'poker'); assert.equal(p.net, net, '떠날 때 정산한 손익 그대로'); assert.equal(p.view.phase, 'playing');
  await rounds(1); await p.host({ do: 'end' }); const names = p.screen.results!.map(x => x.game).sort(); assert.deepEqual(names, ['oldmaid', 'onecard', 'poker']); assert.equal(p.standings.reduce((a, x) => a + x.net, 0), 0);
  await p.host({ do: 'restart' }); assert.equal((p.screen.view as PokerView).net, 0);
});

test('옛 게임 파일로 온 친구는 받지 않고 알려 준다', async () => {
  const t = new Table(62), { p } = await t.open(), link = await p.invite('지훈'), f = new Player(t); await f.conn.send(JSON.stringify({ type: 'join', ...link, device: 'd'.repeat(20) })); assert.equal(f.last('error')!.code, 'OLD_APP'); assert.equal(f.screen, undefined);
});

// ---------- 차례제가 아닌 게임도 같은 방에서 도는지: 모두 동시에 숫자를 고르고, 정해진 시간이 지나면 끝나는 작은 게임 ----------
interface Pick extends Kinds { settings: object; table: { rounds: number }; action: { n: number } | { more: number }; command: never; event: { type: 'done'; sum: number }; brain: object; view: { mine: number | null; left: number }; results: { rounds: number }; round: PickRound }
class PickRound implements Round<Pick['action'], Pick['event']> {
  s: { seats: Seat[]; picks: Record<string, number>; score: number }; constructor(s: PickRound['s']) { this.s = s; }
  turn() { const seats = this.s.seats.filter(x => !(x in this.s.picks)); return seats.length ? { seats, limitMs: 60_000 } : null; }
  alive() { return this.s.seats; }
  act(seat: Seat, a: Pick['action']) {
    if (seat in this.s.picks) throw new IllegalAction('already'); if ('more' in a) { this.s.score += a.more; return { events: [], same: true }; } // 중간 점수만 알린다
    this.s.picks[seat] = a.n; const t = this.turn(); return { events: t ? [] : [{ type: 'done' as const, sum: Object.values(this.s.picks).reduce((x, y) => x + y, 0) }], same: t !== null };
  }
  giveUp() { return { n: 0 }; } save() { return structuredClone(this.s); }
}
const pick: GameLogic<Pick> = {
  id: 'pick', v: 1, seats: { min: 1, max: 8, usual: 4 }, settings: {}, schema: { settings: z.object({}), table: z.object({ rounds: z.number() }), action: z.union([z.object({ n: z.number() }), z.object({ more: z.number() })]) },
  open: () => ({ rounds: 0 }), sit() {}, leave() {}, start: (_, { seats }) => ({ round: new PickRound({ seats: seats.map(s => s.seat), picks: {}, score: 0 }), events: [] }), resume: saved => new PickRound(structuredClone(saved as PickRound['s'])),
  settle(t) { t.rounds++; }, view: ({ round, me }) => ({ mine: me.seat === null ? null : round?.s.picks[me.seat] ?? null, left: round?.turn()?.seats.length ?? 0 }), results: t => t.rounds ? { rounds: t.rounds } : null, brains: l => l.map(() => ({})), decide: () => ({ n: 1 }),
};
test('모두 동시에 고르는 게임: 누가 먼저 해도 차례 번호와 제한 시간이 그대로이고, 시간이 다 되면 끝난다', async () => {
  const t = new Table(63, [pick]), { p } = await t.play('pick', {}, 4), f = new Player(t); await f.join(await p.invite('지훈')); await t.until(() => p.screen.room.phase === 'playing' && f.screen.room.me !== null);
  const { no, deadline } = p.screen.room.turn!; assert.equal(deadline! - t.time, 60_000); assert.equal(p.screen.room.turn!.seats.length, 4);
  await p.act({ more: 5 }); await p.act({ n: 7 }); assert.equal(p.seen<Pick['view']>().mine, 7); assert.equal(f.seen<Pick['view']>().mine, null); assert.equal(f.screen.room.turn!.no, no); assert.equal(f.screen.room.turn!.deadline, deadline); assert.equal(p.myTurn, false);
  await p.act({ n: 8 }); assert.equal(p.last('error')!.code, 'LATE', '한 번만'); await t.until(() => f.screen.room.turn!.seats.length === 1); assert.equal(f.myTurn, true, 'AI 둘은 차례로 끝냈다'); assert.equal(f.screen.room.turn!.no, no);
  await t.until(() => p.screen.room.phase === 'result'); assert.equal(t.time, deadline, '제한 시간에 끝났다'); assert.deepEqual(p.screen.room.log, [{ type: 'done', sum: 9 }]); assert.equal(t.state.members[1].away, false, '시간을 정해 둔 게임은 자리 비움으로 치지 않는다');
});
test('혼자서도 할 수 있는 게임은 AI 없이 한 자리로 돈다', async () => {
  const t = new Table(64, [pick]), { p } = await t.play('pick', {}, 1); await t.until(() => p.myTurn); assert.equal(p.screen.room.seats.length, 1); assert.ok(p.screen.room.turn!.deadline); await p.act({ n: 3 }); assert.equal(p.screen.room.phase, 'result');
});

test('원카드에서 이어 내는 동안에는 10초를 새로 주고, 지나면 먹지 않고 넘어간다', async () => {
  const t = new Table(77), g = games.find(x => x.id === 'onecard')!, { p } = await t.play('onecard', g.settings, 3); type V = { more: boolean; hand: string[]; playable: string[] };
  const pair = () => { const v = p.seen<V>(); return v.playable.find(c => c[0] !== 'X' && v.hand.some(x => x !== c && x[0] === c[0])); };
  for (let i = 0; i < 3000 && !(p.myTurn && !p.seen<V>().more && pair()); i++) { if (p.myTurn) await p.act(p.seen<V>().more ? { type: 'stop' } : { type: 'draw' }); else await t.tick(); }
  const no = p.screen.room.turn!.no; await p.act({ type: 'play', card: pair()! }); assert.ok(p.myTurn && p.seen<V>().more); assert.notEqual(p.screen.room.turn!.no, no); assert.equal(p.screen.room.turn!.deadline! - t.time, 10_000); assert.equal(p.screen.room.turn!.limit, 10_000); const n = p.seen<V>().hand.length;
  await t.until(() => p.screen.room.phase !== 'playing' || !p.seen<V>().more); assert.equal(p.seen<V>().hand.length, n); assert.equal(t.state.members[0].away, false);
});

test('숨길 것이 있는 게임은 남의 패를 보내지 않는다', async () => {
  for (const game of ['oldmaid', 'onecard']) {
    const t = new Table(65), g = games.find(x => x.id === game)!; let checked = 0, hidden = 0;
    t.onMessage = (_, m: ServerMessage) => {
      if (m.type !== 'view' || m.room.phase !== 'playing') return; const v = m.view as { hand: string[]; top?: string; got?: string | null; gave?: string | null }, open = new Set([...v.hand, v.top, v.gave, ...(JSON.stringify(m.room.log).match(/(?<=")([2-9TJQKA][shdc]|X[12])(?=")/g) ?? [])]);
      for (const [c] of JSON.stringify(m).matchAll(/(?<=")([2-9TJQKA][shdc]|X[12])(?=")/g)) { assert.ok(open.has(c), `${game}: 보이면 안 되는 카드 ${c}`); checked++; }
      const data = t.state.play!.data as { hands: { seat: number; cards: string[] }[] }; hidden += data.hands.filter(h => h.seat !== m.room.me && h.cards.some(c => !open.has(c))).length;
      assert.ok(!/"brain"|"level":|"deck":\[/.test(JSON.stringify(m)));
    };
    const { p } = await t.play(game, g.settings, 5), f = new Player(t); await f.join(await p.invite('지훈'));
    for (let i = 0; i < 4000 && t.state.round < 8; i++) { for (let x; x = [p, f].find(b => b.myTurn);) await x.act(game === 'oldmaid' ? { type: 'take', at: 0 } : { type: 'draw' }); await t.tick(); }
    assert.ok(checked > 1000 && hidden > 300, `${game} ${checked} ${hidden}`);
  }
});
