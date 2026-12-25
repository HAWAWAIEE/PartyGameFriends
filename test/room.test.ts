import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ServerMessage } from '../src/core/contracts/index.ts';
import { merge, type PokerView } from '../src/games/card/poker/contracts.ts';
import { policy } from '../src/core/policy/index.ts';
import { easy, Player, Table } from './table.ts';

const other = 'other-device'.padEnd(20, 'y');

test('혼자 AI 5명과 홀덤과 드로우를 번갈아 300판 쳐도 칩이 맞고, 비밀은 새지 않는다', async () => {
  const t = new Table(11), r = t.random; let shown = 0;
  t.onMessage = (_, m: ServerMessage) => {
    const s = JSON.stringify(m);
    assert.ok(!/secretHash|deviceHash|"deck"|"data"/.test(s));
    if (m.type !== 'view') return;
    const v = merge(m.room, m.view as PokerView);
    if (v.phase !== 'ended') assert.ok(!/"skill"|"style"|"level"|"brain"/.test(s), 'AI의 실력이나 성향이 새어 나감');
    for (const x of v.seats) if (x && x.cards) { assert.equal(v.street, 'showdown'); assert.notEqual(x.status, 'folded'); shown++; }
  };
  const { p } = await t.open();
  while (t.state.round < 300 || t.state.phase !== 'result') {
    if (t.state.phase === 'result' && p.screen.member.out) await p.rebuy();
    // 참가 요청은 반만 받고, 거절한 자리는 나중에 부른다
    const k = p.screen.host!.asking[0]; if (k && r() < .7) await p.host({ do: 'answer', ...k, allow: r() < .5 });
    else if (!k && p.view.seats.some(s => s!.bust && s!.kind === 'ai' && !s!.next) && (t.state.phase === 'idle' || r() < .02)) await p.host({ do: 'call', seat: null });
    if (t.state.phase === 'result' && t.state.round % 20 === 0) await p.set({ variant: t.state.round % 40 ? 'draw' : 'holdem' });
    if (!p.myTurn) { if (t.state.phase === 'result') await p.send({ type: 'next' }); else await t.tick(); continue; }
    const L = p.view.legal!, x = r();
    if (r() < .02) { const link = t.state.members[0]; assert.ok(link); } // 저장본은 늘 읽을 수 있다
    await p.act(L.discard !== null ? { type: 'discard', cards: [0, 1, 2].slice(0, Math.floor(r() * 4)) } : L.raise && x < .2 ? { type: 'raiseTo', amount: x < .05 ? L.raise.max : L.raise.min } : x > .7 && !L.check ? { type: 'fold' } : easy(p));
    assert.equal(p.last('error'), undefined);
  }
  assert.ok(shown > 100);
  await p.host({ do: 'end' });
  const st = p.standings; assert.equal(p.view.phase, 'ended');
  assert.equal(st.reduce((a, x) => a + x.net, 0), 0, '손익의 합은 0');
  assert.ok(st.filter(x => x.kind === 'ai').every(x => x.level)); assert.ok(st.length > 6);
  await p.host({ do: 'restart' }); await t.until(() => p.view.phase === 'playing'); assert.equal(p.view.handNo, 1); assert.equal(p.net, 0);
});

test('종목을 바꿔도 버튼과 판 번호가 이어진다', async () => {
  const t = new Table(5), { p } = await t.open('holdem'); const seen: [number, number, string][] = [];
  for (let k = 1; k <= 6; k++) {
    await t.until(() => p.view.phase === 'playing' && p.view.handNo === k); seen.push([k, p.view.button!, p.view.game]);
    await p.set({ variant: k % 2 ? 'draw' : 'holdem' });
    await t.until(() => { if (p.myTurn) void p.act({ type: 'fold' }).catch(() => {}); return p.view.phase === 'result'; });
  }
  seen.forEach(([k, b, g], i) => { assert.equal(g, k % 2 ? 'holdem' : 'draw'); if (i) assert.equal(b, (seen[i - 1][1] + 1) % 6); });
});

test('친구는 자기 링크로만 들어오고, AI 하나를 밀어내고 앉는다', async () => {
  const t = new Table(2), { p } = await t.open(); await t.until(() => p.view.phase === 'playing');
  const link = await p.invite('지훈');
  const bad = new Player(t); await bad.join({ member: link.member, secret: '0'.repeat(32) }); assert.equal(bad.last('error')!.code, 'BAD_INVITE'); assert.equal(bad.screen, undefined);
  await bad.send({ type: 'next' }); assert.equal(bad.last('error')!.code, 'NOT_JOINED');
  const f = new Player(t); await f.join(link);
  assert.equal(f.view.me, null, '치던 판은 관전'); assert.equal(f.screen.member.seated, false); assert.equal(f.screen.host, null);
  await t.until(() => { if (p.myTurn) void p.act({ type: 'fold' }); return f.view.me !== null; });
  assert.equal(p.view.seats.filter(s => s!.kind === 'human').length, 2); assert.equal(p.view.seats.length, 6);
  assert.ok(f.view.me!.cards.length); assert.equal(p.view.seats[f.view.me!.seat]!.cards, null); assert.equal(p.view.seats[f.view.me!.seat]!.name, '지훈');
  await f.host({ do: 'end' }); assert.equal(f.last('error')!.code, 'NOT_ALLOWED');
});

test('같은 기기는 자리로 돌아오고, 다른 기기는 방장이 허용해야 옮겨 간다', async () => {
  const t = new Table(3), { p } = await t.open(), link = await p.invite('지훈'), f = new Player(t); await f.join(link);
  await t.until(() => p.myTurn || f.view.me !== null); const seat = f.view.me?.seat ?? null;
  await f.conn.close(); assert.equal(p.screen.host!.invites[0].online, false);
  const again = new Player(t); await again.join(link); if (seat !== null) assert.equal(again.view.me!.seat, seat);
  const thief = new Player(t); await thief.join(link, other);
  assert.ok(thief.last('waitingDevice')); assert.equal(thief.screen, undefined, '확인 전에는 아무 화면도 보내지 않는다'); assert.ok(p.screen.host!.invites[0].waitingDevice);
  await p.host({ do: 'allowDevice', member: link.member, allow: false }); assert.equal(thief.closed, 'denied'); assert.equal(again.closed, null);
  const phone = new Player(t); await phone.join(link, other); await p.host({ do: 'allowDevice', member: link.member, allow: true });
  assert.equal(again.closed, 'otherDevice'); assert.ok(phone.screen); assert.equal(phone.closed, null);
  const old = new Player(t); await old.join(link); assert.ok(old.last('waitingDevice'), '이제 예전 기기가 확인을 받아야 한다');
});

test('취소한 링크는 죽고, 재발급하면 자리와 손익이 이어진다', async () => {
  const t = new Table(4), { p } = await t.open('draw'), link = await p.invite('지훈'), f = new Player(t); await f.join(link);
  await t.until(() => { for (const x of [p, f]) if (x.screen && x.myTurn) void x.act(easy(x)); return p.view.phase === 'result' && f.view.me !== null && f.view.handNo > 1; });
  const seat = f.view.me!.seat, net = f.net;
  await p.host({ do: 'reissue', member: link.member }); const fresh = p.last('invited')!; assert.equal(f.closed, 'revoked');
  const old = new Player(t); await old.join(link); assert.equal(old.last('error')!.code, 'BAD_INVITE');
  const back = new Player(t); await back.join(fresh, other); assert.equal(back.view.me!.seat, seat); assert.equal(back.net, net);
  await p.host({ do: 'revoke', member: link.member }); assert.equal(back.closed, 'revoked');
  const gone = new Player(t); await gone.join(fresh, other); assert.equal(gone.last('error')!.code, 'BAD_INVITE');
  assert.equal(t.state.seats[seat]!.kind, 'ai', 'AI가 자리를 채운다');
});

test('늦거나 겹친 버튼은 버린다', async () => {
  const t = new Table(6), { p } = await t.open(); await t.until(() => p.myTurn);
  const c = { type: 'act', round: p.view.handNo, turn: p.view.turn!.no, action: easy(p) } as const;
  await p.send(c); const stack = t.state.turn; await p.send(c); assert.equal(p.last('error')!.code, 'LATE'); assert.equal(t.state.turn, stack);
  await t.until(() => p.myTurn || p.view.phase === 'result'); if (p.myTurn) { await p.act({ type: 'raiseTo', amount: 99999 }); assert.equal(p.last('error')!.code, 'BAD_ACTION'); }
  await p.conn.send('{'); assert.equal(p.last('error')!.code, 'BAD_MESSAGE');
});

test('시간이 다 되면 대신 접고, 두 번 연속이면 다음 판부터 건너뛴다', async () => {
  const t = new Table(8), { p } = await t.open('holdem', ['low']); await t.until(() => p.myTurn);
  assert.equal(p.view.turn!.deadline, null, '혼자일 때는 재촉하지 않는다');
  const f = new Player(t); await f.join(await p.invite('지훈')); await f.send({ type: 'leave' }); // 구경만 하는 친구
  assert.equal(p.view.turn!.deadline, t.time + policy.time.turnMs);
  await t.until(() => t.state.members[0].away || t.state.phase === 'idle'); await t.until(() => t.state.phase === 'idle');
  assert.equal(t.state.members[0].away, true); const hands = t.state.round; for (let i = 0; i < 5 && t.room.wakeTime() !== null; i++) await t.tick(); assert.equal(t.state.round, hands, '사람이 없으면 판을 시작하지 않는다');
  await p.send({ type: 'sit' }); await t.until(() => p.view.phase === 'playing');
});

test('방이 꺼졌다 켜져도 같은 판을 이어 치고, 다음 판도 시작한다', async () => {
  for (const game of ['holdem', 'draw'] as const) {
    const t = new Table(9), { p, link } = await t.open(game); let me = p;
    for (let k = 0; k < 40; k++) {
      await t.until(() => me.myTurn || me.view.phase === 'result');
      const before = me.view; t.boot(); me = new Player(t); await me.join(link);
      assert.deepEqual(me.view.me, before.me); assert.equal(me.view.pot, before.pot); assert.deepEqual(me.view.legal, before.legal); assert.deepEqual(me.view.seats.map(s => s!.bet), before.seats.map(s => s!.bet));
      if (me.myTurn) await me.act(easy(me)); else { if (me.screen.member.out) await me.rebuy(); await me.send({ type: 'next' }); }
    }
    assert.ok(t.state.round > 4);
  }
});

test('모두 나가면 30분 뒤 방이 사라지고, 그 전에 돌아오면 남는다', async () => {
  const t = new Table(10), { p, link } = await t.open(); await p.conn.close();
  t.time += 10 * 60_000; await t.room.host.onWake(); const back = new Player(t); await back.join(link); assert.ok(back.screen);
  await back.conn.close(); await t.until(() => t.text === null, 200); const late = new Player(t); await late.join(link); assert.equal(late.last('error')!.code, 'NO_ROOM');
});

test('자리를 떠나면 정산하고, 사람 여섯이 다 앉으면 일곱째는 관전한다', async () => {
  const t = new Table(12), { p } = await t.open(), all = [p];
  for (let i = 0; i < 6; i++) { const f = new Player(t); await f.join(await p.invite('친구' + i)); all.push(f); }
  const play = () => { for (const x of all) if (x.screen && x.myTurn) void x.act(easy(x)); };
  await t.until(() => { play(); return p.view.handNo >= 3 && p.view.phase === 'result'; });
  assert.equal(p.view.seats.filter(s => s!.kind === 'human').length, 6); const watcher = all.find(x => x.view.me === null)!; assert.ok(watcher);
  const goer = all.find(x => x !== p && x.view.me !== null)!, net = goer.net; await goer.send({ type: 'leave' });
  assert.equal(goer.screen.member.seated, false); assert.equal(goer.net, net);
  await t.until(() => { play(); return watcher.view.me !== null; });
  await p.host({ do: 'end' }); await t.until(() => { play(); return p.view.phase === 'ended'; }); assert.equal(p.standings.reduce((a, x) => a + x.net, 0), 0);
});

test('탈락하면 그 자리에 남고, 새 사람은 방장이 허용해야 다음 판에 앉는다', async () => {
  const t = new Table(21), { p } = await t.open('holdem', ['low']); const dead = () => p.view.seats.filter(s => s!.bust && s!.kind === 'ai');
  const f = new Player(t); await f.join(await p.invite('지훈'));
  const play = async () => { if (p.screen.member.out) await p.rebuy(); if (f.screen.member.out) await f.rebuy(); for (const x of [p, f]) if (x.screen && x.myTurn) { const L = x.view.legal!; await x.act(L.raise ? { type: 'raiseTo', amount: L.raise.max } : easy(x)); } };
  const go = async (ok: () => boolean) => { for (let i = 0; i < 5000; i++) { if (ok()) return; await play(); if (ok()) return; await t.tick(); } throw new Error('오지 않음'); };
  await go(() => p.screen.host!.asking.length > 0);
  const k = p.screen.host!.asking[0], lost = p.view.seats[k.seat]!; assert.ok(lost.bust); assert.notEqual(lost.name, k.name); assert.equal(f.screen.host, null);
  assert.equal(JSON.stringify(f.screen).includes(k.name), false, '요청은 방장에게만 보인다');
  await f.host({ do: 'answer', ...k, allow: true }); assert.equal(f.last('error')!.code, 'NOT_ALLOWED');
  // 거절하면 자리는 탈락한 채로 남고, 다시 묻지 않는다
  await p.host({ do: 'answer', ...k, allow: false }); await p.host({ do: 'answer', ...k, allow: true }); assert.equal(p.last('error')!.code, 'LATE');
  const at = t.state.round; await go(() => t.state.round >= at + 2 && p.myTurn); assert.ok(p.view.seats[k.seat]!.bust); assert.equal(p.view.seats[k.seat]!.name, lost.name); assert.ok(!p.screen.host!.asking.some(x => x.seat === k.seat));
  // 치는 중에 부르면 다음 판부터
  await p.host({ do: 'call', seat: k.seat }); const next = p.view.seats[k.seat]!.next!; assert.ok(next && next !== k.name && next !== lost.name); assert.equal(p.view.seats[k.seat]!.name, lost.name);
  await p.host({ do: 'call', seat: k.seat }); assert.equal(p.last('error')!.code, 'LATE', '두 번 눌러도 한 명');
  const now = t.state.round; await go(() => t.state.round > now && p.view.phase === 'playing'); assert.equal(p.view.seats[k.seat]!.name, next); assert.ok(p.view.seats[k.seat]!.cardCount > 0);
  // 새 친구는 산 AI보다 탈락한 자리에 먼저 앉는다
  await go(() => p.view.phase === 'result' && dead().length > 0); for (const x of [...p.screen.host!.asking]) await p.host({ do: 'answer', ...x, allow: false });
  const seats = dead().map(s => s!.seat), g = new Player(t); await g.join(await p.invite('서연')); await go(() => g.view.me !== null); assert.ok(seats.includes(g.view.me!.seat));
  await p.host({ do: 'end' }); await go(() => p.view.phase === 'ended'); assert.equal(p.standings.reduce((a, x) => a + x.net, 0), 0);
});
test('모두 탈락하고 새 사람을 거절하면 멈췄다가, 부르면 이어진다', async () => {
  const t = new Table(22), { p } = await t.open('holdem', ['low']);
  for (let i = 0; i < 20000 && t.state.phase !== 'idle' || t.state.round === 0; i++) {
    if (p.screen.member.out) await p.rebuy(); for (const k of [...p.screen.host!.asking]) await p.host({ do: 'answer', ...k, allow: false });
    if (p.myTurn) { const L = p.view.legal!; await p.act(L.raise ? { type: 'raiseTo', amount: L.raise.max } : easy(p)); } else await t.tick();
  }
  assert.equal(p.view.seats.filter(s => s!.bust).length, 5); const n = t.state.round; for (let i = 0; i < 5; i++) await t.tick(); assert.equal(t.state.round, n);
  await p.host({ do: 'call', seat: null }); await t.until(() => p.view.phase === 'playing'); assert.equal(p.view.seats.filter(s => s!.cardCount).length, 2);
});
test('다른 버전이 남긴 저장본은 고장 내지 않고 없는 방으로 본다', async () => {
  for (const spoil of [(r: any) => { r.v = 1; }, (r: any) => { r.tables.poker.v = 99; }, (r: any) => { r.tables.gone = r.tables.poker; }]) {
    const t = new Table(23), { link } = await t.open(), old = JSON.parse(t.text!); spoil(old); t.text = JSON.stringify(old); t.boot();
    const p = new Player(t); await p.join(link); assert.equal(p.last('error')!.code, 'NO_ROOM'); assert.equal(p.screen, undefined);
  }
});

test('판돈은 방을 만들 때 정하고, 바꾸면 다음 판부터 쓴다', async () => {
  const t = new Table(31), { p } = await t.open('holdem', ['low'], { small: 25, big: 50, buyIn: 3000 }); await t.until(() => p.view.phase === 'playing');
  const paid = () => p.view.log.flatMap(e => e.type === 'blind' ? [e.put] : []); assert.deepEqual(paid(), [25, 50]); assert.equal(t.boughtIn, 18000);
  await p.set({ small: 50, big: 100, buyIn: 10000 }); assert.deepEqual(p.view.blinds, { small: 25, big: 50 }, '치던 판은 그대로'); assert.equal(p.view.next.big, 100);
  await t.until(() => { if (p.myTurn) void p.act({ type: 'fold' }); return p.view.handNo === 2; }); assert.deepEqual(p.view.blinds, { small: 50, big: 100 }); assert.deepEqual(paid(), [50, 100]);
  assert.equal(t.boughtIn, 18000, '앉아 있던 사람의 칩은 그대로');
  const f = new Player(t); await f.join(await p.invite('지훈')); await t.until(() => { for (const x of [p, f]) if (x.screen && x.myTurn) void x.act({ type: 'fold' }); return f.view.me !== null; });
  assert.equal(t.chipsAt(f.view.me!.seat).boughtIn, 10000, '새로 앉으면 새 시작 칩');
  await p.set({ small: 50, big: 100, buyIn: 100 }); assert.equal(p.last('error')!.code, 'BAD_MESSAGE'); await f.set({ small: 5, big: 10, buyIn: 1000 }); assert.equal(f.last('error')!.code, 'NOT_ALLOWED');
});

test('인원은 둘부터 여덟까지, 바꾸면 다음 판부터 맞춘다', async () => {
  for (const [size, game] of [[2, 'holdem'], [8, 'holdem'], [8, 'draw'], [3, 'draw']] as const) {
    const t = new Table(40 + size), { p } = await t.open(game, ['low', 'high'], undefined, size), r = t.random; assert.equal(p.view.seats.length, size);
    const play = async (hands: number) => { while (t.state.round < hands || t.state.phase !== 'result') {
      if (p.screen.member.out) await p.rebuy(); for (const k of [...p.screen.host!.asking]) await p.host({ do: 'answer', ...k, allow: true });
      if (p.myTurn) { const L = p.view.legal!; await p.act(L.discard !== null ? { type: 'discard', cards: [0, 1, 2] } : L.raise && r() < .1 ? { type: 'raiseTo', amount: L.raise.max } : easy(p)); } else await t.tick();
    } };
    await play(25); let at = t.state.round;
    for (const next of [5, 8, 2, 6]) {
      await p.host({ do: 'setSize', size: next }); assert.equal(p.view.seats.length === next, p.view.seats.length === t.state.nextSize); await play(at + 4); at = t.state.round;
      assert.equal(p.view.seats.length, next); assert.equal(p.view.seats.filter(s => s!.kind === 'human').length, 1); assert.equal(p.view.seats[p.view.me!.seat]!.name, '방장'); assert.ok(p.view.button! < next);
    }
    await p.host({ do: 'end' }); assert.equal(p.standings.reduce((a, x) => a + x.net, 0), 0);
  }
});
test('인원을 줄여도 앉아 있는 친구는 내보내지 않는다', async () => {
  const t = new Table(51), { p } = await t.open(), all = [p]; for (let i = 0; i < 3; i++) { const f = new Player(t); await f.join(await p.invite('친구' + i)); all.push(f); }
  const go = (ok: () => boolean) => t.until(() => { for (const x of all) if (x.screen && x.myTurn) void x.act(easy(x)); return ok(); });
  await go(() => all.every(x => x.view.me !== null)); await p.host({ do: 'setSize', size: 2 }); const n = t.state.round; await go(() => p.view.handNo > n && p.view.phase === 'playing');
  assert.equal(p.view.seats.length, 4); for (const x of all) assert.equal(p.view.seats[x.view.me!.seat]!.name, x.screen.member.name);
  await p.host({ do: 'setSize', size: 8 }); const k = t.state.round; await go(() => p.view.handNo > k && p.view.phase === 'playing'); assert.equal(p.view.seats.length, 8); assert.equal(p.view.seats.filter(s => s!.kind === 'ai').length, 4);
});
