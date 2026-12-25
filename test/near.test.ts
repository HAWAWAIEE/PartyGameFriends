// 폰끼리 직접 잇는 방을 진짜 WebRTC로 확인한다. 브라우저 대신 같은 엔진(libwebrtc)을 Node에서 쓴다.
import assert from 'node:assert/strict';
import { after, describe, test as one } from 'node:test';
import wrtc from '@roamhq/wrtc';
import type { ClientCommand, Pass, ServerMessage } from '../src/core/contracts/index.ts';
import { nearGuest, nearHost, type NearGuest, type NearHost } from '../src/core/host/index.ts';
import { policy } from '../src/core/policy/index.ts';
import { games } from '../src/app/games.ts';
import { merge, type PokerView } from '../src/games/card/poker/contracts.ts';
import { pack, unpack, type Code } from '../src/core/host/near/code.ts';
import { lock, newKey, readTicket, unlock, writeTicket } from '../src/core/host/near/door.ts';
import { brokers, type OpenPost } from '../src/core/host/near/post.ts';
import { mailman } from './mailman.ts';

type Screen = Extract<ServerMessage, { type: 'view' }>;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(ok: () => unknown, ms = 20000, what = '') { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw new Error('시간 초과 ' + what); await sleep(10); } }
const FRESH = { name: '방장', game: 'poker', settings: { variant: 'holdem', small: 5, big: 10, buyIn: 1000 }, size: 4, levels: ['mid' as const] };

/** 폰 하나. freeze로 화면을 재우고(타이머가 멈추고 온 말도 못 읽음), cut으로 연결까지 잃게 한다 */
class Phone {
  lines: RTCPeerConnection[] = []; got: ServerMessage[] = []; closed: string | null = null; on = false; asleep = false; ticks: (() => void)[] = []; late: (() => void)[] = []; timer = setInterval(() => { if (!this.asleep) for (const f of this.ticks) f(); }, 50);
  make = () => {
    const pc = new wrtc.RTCPeerConnection({ iceServers: [] }) as RTCPeerConnection, phone = this; this.lines.push(pc);
    const guard = (c: RTCDataChannel) => new Proxy(c, { get: (t, k) => { const v = Reflect.get(t, k, t); return typeof v === 'function' ? v.bind(t) : v; }, set: (t, k, f) => { Reflect.set(t, k, typeof f === 'function' ? (e: unknown) => { if (phone.asleep) phone.late.push(() => f(e)); else f(e); } : f, t); return true; } });
    return new Proxy(pc, { get: (t, k) => { const v = Reflect.get(t, k, t); if (k === 'createDataChannel') return (n: string, o?: RTCDataChannelInit) => guard(t.createDataChannel(n, o)); return typeof v === 'function' ? v.bind(t) : v; },
      set: (t, k, f) => { Reflect.set(t, k, k === 'ondatachannel' ? (e: RTCDataChannelEvent) => { const run = () => f({ channel: guard(e.channel) }); if (phone.asleep) phone.late.push(run); else run(); } : f, t); return true; } });
  };
  tick = (f: () => void) => { this.ticks.push(f); return () => { this.ticks = this.ticks.filter(x => x !== f); }; };
  wake() { this.asleep = false; for (const f of this.late.splice(0)) f(); }
  get screen() { return this.got.findLast(m => m.type === 'view') as Screen; } get view() { return merge(this.screen.room, this.screen.view as PokerView); }
  bye() { clearInterval(this.timer); for (const l of this.lines) l.close(); }
}
const phones: Phone[] = []; after(() => { for (const p of phones) p.bye(); setTimeout(() => process.exit(), 300).unref(); });
const phone = () => { const p = new Phone(); phones.push(p); return p; };
const NO_POST: OpenPost = () => ({ say() {}, hear() {}, wake() {}, close() {} });
async function room(shelf = { text: null as string | null }, saved: { link: Pass; room: string; key?: string } | null = null, fresh: object = FRESH, post = NO_POST) {
  const p = phone(), h: NearHost = await nearHost({ post, games, shelf: { get: () => shelf.text, set: t => { shelf.text = t; } }, device: 'host-device'.padEnd(20, 'x'), make: p.make, tick: p.tick, fresh: saved ? null : fresh as typeof FRESH, saved, message: m => p.got.push(m), closed: r => { p.closed = r; }, arrived: () => {} });
  await until(() => p.screen); return { p, h, shelf };
}
async function join(h: NearHost, name: string, pass: Pass | null = null, device = name.padEnd(20, 'd')) {
  const p = phone(); let mine = pass;
  const g = (await nearGuest({ offer: await h.call(), post: NO_POST, name, device, pass, make: p.make, tick: p.tick, seated: x => { mine = x; }, message: m => p.got.push(m), closed: r => { p.closed = r; }, online: y => { p.on = y; }, full: () => { p.closed = 'full'; } }))!;
  assert.equal(await h.answer(g.answer!), 'ok'); await until(() => p.screen, 8000, name + ' 입장'); return { p, g, pass: () => mine! };
}
/** 각자 자기 차례면 체크나 콜. 결과가 나오면 다음 */
function play(list: { p: Phone; send(c: ClientCommand): void }[]) {
  for (const { p, send } of list) {
    if (!p.screen || p.asleep) continue; const v = p.view, key = `${v.handNo}.${v.turn?.no}.${v.phase}`; if ((p as { did?: string }).did === key) continue; (p as { did?: string }).did = key;
    if (v.phase === 'result') send(p.screen.member.out ? { type: 'game', command: { type: 'rebuy' } } : { type: 'next' }), send({ type: 'next' }); else if (v.legal) send({ type: 'act', round: v.handNo, turn: v.turn!.no, action: v.legal.discard !== null ? { type: 'discard', cards: [] } : v.legal.check ? { type: 'check' } : { type: 'call' } });
  }
}
const chipsOf = (text: string) => { const r = JSON.parse(text), all = Object.values(r.tables.poker.table.players) as { stack: number; boughtIn: number; cashedOut: number }[]; return all.reduce((a, x) => a + x.stack + x.cashedOut - x.boughtIn, 0); };

// 기다리는 시간이 대부분이라 함께 돌린다
describe('폰끼리 직접', { concurrency: true }, () => {
const test = one;
test('QR에 담는 글은 짧고, 되돌려도 같고, 이상한 글은 거른다', () => {
  const c: Code = { kind: 'offer', id: '01020304', room: 'aabbccdd', print: 'ab'.repeat(32), ufrag: 'YORi', pwd: '/KIRPwQi8aCMBP0cnKiuYXAG', at: [{ host: '192.168.0.12', port: 42622 }, { host: '01234567-89ab-4def-8123-456789abcdef.local', port: 5000 }, { host: '2001:db8::1', port: 9 }] };
  const s = pack(c); assert.deepEqual(unpack(s), c); assert.ok(s.length < 190, String(s.length)); assert.match(s, /^[\w-]+$/);
  for (const bad of ['', 'x', s.slice(0, 60), s.slice(0, -3), s + '!!', 'A'.repeat(200), pack({ ...c, ufrag: 'a\r\na=x' }), pack({ ...c, at: [{ host: 'x y', port: 1 }] })]) assert.equal(unpack(bad), null, bad.slice(0, 20));
});

test('링크 하나: 방장이 아무것도 안 해도 둘이 들어오고, 끊겨도 저절로 돌아오고, 중계소는 내용을 못 읽는다', async () => {
  const mail = mailman(), post = () => brokers(['wss://a/mqtt', 'wss://b/mqtt'], () => mail.Socket), { p, h, shelf } = await room(undefined, null, FRESH, post());
  assert.match(h.ticket, /^[\w-]{27}$/); assert.equal(writeTicket(readTicket(h.ticket)!), h.ticket);
  const enter = async (name: string, ticket = h.ticket) => { const q = phone(); let pass: Pass | null = null; const g = (await nearGuest({ offer: ticket, post: post(), name, device: name.padEnd(20, 'd'), pass, make: q.make, tick: q.tick, seated: x => { pass = x; }, message: m => q.got.push(m), closed: r => { q.closed = r; }, online: y => { q.on = y; }, full: () => { q.closed = 'full'; } }))!; assert.equal(g.answer, null); return { p: q, g }; };
  const [a, b] = await Promise.all([enter('지훈'), enter('서연')]); await until(() => a.p.screen && b.p.screen, 12000, '둘이 한꺼번에 입장');
  const all = [{ p, send: h.send }, { p: a.p, send: a.g.send }, { p: b.p, send: b.g.send }]; await until(() => { play(all); return a.p.view.me && b.p.view.me; }, 40000, '앉기'); assert.equal(p.view.seats.filter(s => s?.kind === 'human').length, 3);
  // 게임은 중계소를 지나지 않고, 들어온 친구는 중계소를 떠난다
  await until(() => mail.count() === 2, 3000, '방장만 남음'); const n = mail.seen.length; assert.ok(n < 24, String(n)); assert.ok(!mail.seen.some(x => /192\.|10\.|\.local|지훈|YORi/.test(Buffer.from(x.split(' ')[1], 'base64url').toString('latin1')))); play(all); await sleep(500); assert.equal(mail.seen.length, n);
  // 열쇠가 다른 사람은 못 들어온다
  const t = readTicket(h.ticket)!, thief = await enter('도둑', writeTicket({ ...t, key: newKey() })); await sleep(1500); assert.ok(!thief.p.screen); thief.g.stop();
  // 줄이 모두 끊기면 친구가 저절로 다시 두드려 같은 자리로 온다
  const seat = a.p.view.me!.seat; await until(() => { play(all); return a.p.view.phase === 'playing'; }, 20000); a.p.lines.forEach(l => l.close()); await until(() => !a.p.on, 9000, '끊김'); await until(() => a.p.on, 20000, '저절로 이어짐'); await sleep(500); assert.equal(a.p.view.me!.seat, seat); assert.equal(p.screen.host!.invites.length, 2);
  // 방장이 화면을 닫았다 다시 열어도 같은 링크가 통한다
  h.stop(); p.bye(); const back = await room(shelf, { link: h.link, room: h.room, key: h.key }, FRESH, post()); assert.equal(back.h.ticket, h.ticket); await until(() => a.p.on && b.p.on && back.p.screen.host!.invites.filter(x => x.online).length === 2, 30000, '둘 다 돌아옴');
  // 중계소가 한동안 죽었다 살아나도 된다
  mail.down = true; await sleep(300); const c = await enter('민수'); await sleep(1500); assert.ok(!c.p.screen); mail.down = false; await until(() => c.p.screen, 25000, '되살아난 뒤 입장'); for (const x of [a, b, c]) x.g.stop(); back.h.stop();
});
test('쪽지는 열쇠 없이는 못 열고, 한 글자만 바꿔도 버린다', () => {
  const k = newKey(), text = 'A'.repeat(300) + '가나다', s = lock(k, text); assert.equal(unlock(k, s), text); assert.notEqual(lock(k, text), s); assert.equal(unlock(newKey(), s), null); assert.ok(!s.includes('QUFB'));
  for (const i of [0, 20, s.length - 3]) assert.equal(unlock(k, s.slice(0, i) + (s[i] === 'B' ? 'C' : 'B') + s.slice(i + 1)), null, String(i)); for (const bad of ['', '안녕', s.slice(5), 'x'.repeat(5000)]) assert.equal(unlock(k, bad), null);
});
test('친구 둘이 방장 폰에 바로 붙어 함께 치고, 남의 패는 안 온다', async () => {
  const { p, h, shelf } = await room(), a = await join(h, '지훈'), b = await join(h, '서연'), all = [{ p, send: h.send }, { p: a.p, send: a.g.send }, { p: b.p, send: b.g.send }];
  assert.equal(await h.answer(a.g.answer!), 'old', '한 번 쓴 QR'); assert.equal(await h.answer('안녕'), 'bad');
  await until(() => { play(all); return p.view.handNo >= 4 && a.p.view.me && b.p.view.me; }, 60000, '4번째 판');
  assert.deepEqual(p.view.seats.filter(s => s!.kind === 'human').map(s => s!.name).sort(), ['방장', '서연', '지훈']); await until(() => a.p.view.handNo === p.view.handNo && b.p.view.handNo === p.view.handNo);
  for (const x of [a, b]) { assert.equal(x.p.screen.host, null); for (const m of x.p.got) if (m.type === 'view') { const v = merge(m.room, m.view as PokerView), open = [...v.board, ...(v.me?.cards ?? []), ...v.seats.flatMap(s => s?.cards ?? [])]; for (const [c] of JSON.stringify(m).matchAll(/(?<=")[2-9TJQKA][shdc](?=")/g)) assert.ok(open.includes(c)); } }
  assert.ok(!p.got.some(m => m.type === 'invited'), '방장 화면에 초대가 새지 않는다'); if (p.view.phase === 'result') assert.equal(chipsOf(shelf.text!), 0);
  // 방장이 내보내면 끊긴다
  h.send({ type: 'host', action: { do: 'revoke', member: b.pass().member } }); await until(() => b.p.closed === 'revoked', 5000); h.stop(); a.g.stop();
});

for (const who of ['친구', '방장'] as const) test(`${who} 폰이 잠깐 다른 앱에 갔다 와도 QR 없이 이어진다`, async () => {
  const { p, h, shelf } = await room(), a = await join(h, '지훈'), all = [{ p, send: h.send }, { p: a.p, send: a.g.send }]; const sleeper = who === '친구' ? a.p : p, other = who === '친구' ? p : a.p;
  await until(() => { play(all); return a.p.view.me && a.p.view.phase === 'playing' && a.p.view.seats.some(s => s!.kind === 'ai'); }, 30000); await sleep(1500);
  // 1. 짧게: 연결은 살아 있고 화면만 멈췄다
  const seat = a.p.view.me!.seat, hand = a.p.view.handNo, cards = a.p.view.me!.cards; sleeper.asleep = true; await sleep(policy.near.sleptMs + 800); assert.equal(other.view.handNo, hand); sleeper.wake();
  await until(() => a.p.on, 4000); assert.deepEqual([a.p.view.me!.seat, a.p.view.me!.cards], [seat, cards], '자리와 패가 그대로');
  // 2. 길게: 연결까지 죽었다
  const mine = who === '친구' ? a.p : p, live = mine.lines.find(l => l.connectionState === 'connected')!, far = other.lines.find(l => l.connectionState === 'connected')!; sleeper.asleep = true; const stack = JSON.parse(shelf.text!).members.length;
  live.close(); void far; await sleep(policy.near.sleptMs + 1500); const t = Date.now(); sleeper.wake();
  await until(() => a.p.on && a.p.view.seats[seat] && other.lines.some(l => l !== far && l.connectionState === 'connected'), 12000, '다시 이어짐'); assert.ok(Date.now() - t < 12000);
  assert.equal(JSON.parse(shelf.text!).members.length, stack, '새 사람으로 들어오지 않는다'); assert.equal(a.p.view.me?.seat ?? seat, seat);
  if (a.p.view.handNo === hand) assert.deepEqual(a.p.view.me!.cards, cards); const n = p.view.handNo; await until(() => { play(all); return p.view.handNo >= n + 2 && a.p.view.handNo >= n + 2; }, 60000, '이어서 두 판'); assert.equal(a.p.view.me!.seat, seat);
  // 3. 한 번 더. 예비 연결은 쓸 때마다 다시 채워진다
  await sleep(2500); const again = (who === '친구' ? a.p : p).lines.filter(l => l.connectionState === 'connected').at(-1)!; sleeper.asleep = true; again.close(); await sleep(policy.near.sleptMs + 1000); sleeper.wake(); await until(() => a.p.on && a.p.got.length, 12000, '두 번째도 이어짐');
  const k = p.view.handNo; await until(() => { play(all); return p.view.handNo > k && a.p.view.handNo > k; }, 40000, '계속'); h.stop(); a.g.stop();
});

test('카드를 만지는 손짓은 두 폰 사이를 바로 오가고, 판에는 남지 않는다', async () => {
  const { p, h, shelf } = await room(undefined, null, { ...FRESH, game: 'oldmaid', settings: {}, size: 2 }), a = await join(h, '지훈'), all = [{ p, send: h.send }, { p: a.p, send: a.g.send }], both = () => all.every(({ p: { screen: { room: r } } }) => r.phase === 'playing' && r.me !== null && r.dealt.includes(r.me));
  await until(() => { if (both()) return true; for (const { p: x, send } of all) { const r = x.screen.room; if (r.phase === 'result') send({ type: 'next' }); else if (r.phase === 'playing' && r.me !== null && r.turn!.seats.includes(r.me)) send({ type: 'act', round: r.round, turn: r.turn!.no, action: { type: 'take', at: 0 } }); } }, 60000, '둘이 함께');
  const [me, other] = p.screen.room.turn!.seats.includes(p.screen.room.me!) ? all : [...all].reverse(), { round, turn } = me.p.screen.room, saved = shelf.text, signs = () => other.p.got.filter(m => m.type === 'sign');
  for (let n = 1; n <= 20; n++) { me.send({ type: 'sign', round, turn: turn!.no, n, data: { z: 'fan', i: 0, h: true, t: n / 20, x: 0, y: 0 } }); await sleep(20); }
  await until(() => signs().length > 10, 3000, '손짓'); assert.equal((signs().at(-1) as { seat: number }).seat, me.p.screen.room.me); assert.equal(shelf.text, saved, '저장하지 않는다'); assert.equal(me.p.got.filter(m => m.type === 'sign').length, 0); h.stop(); a.g.stop();
});

test('방장이 페이지를 닫았다 열어도 방이 이어지고, 친구는 QR을 다시 찍으면 자기 자리로 온다', async () => {
  const one = await room(), a = await join(one.h, '지훈'); const all = [{ p: one.p, send: one.h.send }, { p: a.p, send: a.g.send }]; await until(() => { play(all); return a.p.view.me && one.p.view.handNo >= 2; }, 40000);
  const seat = a.p.view.me!.seat, hand = one.p.view.handNo, { link, room: id } = one.h, pass = a.pass(); one.h.stop(); one.p.bye(); a.g.stop();
  const two = await room(one.shelf, { link, room: id }); assert.equal(two.p.view.handNo, hand); const back = await join(two.h, '지훈', pass); assert.equal(back.p.view.seats[seat]!.name, '지훈');
  const n = two.p.view.handNo; await until(() => { play([{ p: two.p, send: two.h.send }, { p: back.p, send: back.g.send }]); return two.p.view.handNo > n && back.p.view.me; }, 40000); assert.equal(back.p.view.me!.seat, seat); two.h.stop(); back.g.stop();
});
});
