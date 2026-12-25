// 카드 엔진: 진짜 방에 화면 하나와 손짓만 보내는 친구를 붙이고, 손가락으로 끌어 본다
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { games } from '../src/app/games.ts';
import type { ServerMessage, SignDown } from '../src/core/contracts/index.ts';
import { SignLink } from '../src/core/client/signs.ts';
import { policy } from '../src/core/policy/index.ts';
import { memoryRoom } from '../src/core/host/index.ts';
import type { GameScreen, Shown } from '../src/core/screen/index.ts';
import type { CardSign } from '../src/games/card/common/index.ts';
import { muse } from '../src/games/card/common/engine/idle.ts';
import { pokerScreen } from '../src/games/card/poker/screen/index.ts';
import { oldmaidScreen } from '../src/games/card/oldmaid/screen/index.ts';
import { onecardScreen } from '../src/games/card/onecard/screen/index.ts';
import type { OldMaidView } from '../src/games/card/oldmaid/contracts.ts';
import type { OneCardView } from '../src/games/card/onecard/contracts.ts';
import { until } from './browser.ts';
import { seeded } from './oracle.ts';

type View = Extract<ServerMessage, { type: 'view' }>;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms)), CARD = /(?<=")(?:[2-9TJQKA][shdc]|X[12])(?=")/;
after(() => { setTimeout(() => process.exit(), 300).unref(); });
/** 방에 붙은 한 사람. signs에는 받은 손짓이 쌓인다 */
class Eye {
  got: ServerMessage[] = []; conn; onView: (v: View) => void = () => {}; onSign: (m: SignDown) => void = () => {};
  constructor(room: ReturnType<typeof memoryRoom>) { this.conn = room.connect(m => { this.got.push(m); if (m.type === 'view') this.onView(m); }, () => {}, m => { if (m.type === 'sign') { this.got.push(m); this.onSign(m); } }); }
  say(x: object) { return this.conn.send(JSON.stringify(x)); }
  get view() { return this.got.findLast(m => m.type === 'view') as View; } get signs() { return this.got.filter(m => m.type === 'sign') as SignDown[]; }
  act(action: object) { const { round, turn } = this.view.room; return this.say({ type: 'act', round, turn: turn!.no, action }); }
  sign(data: CardSign | null | object, n: number, o: object = {}) { const { round, turn } = this.view.room; return this.say({ type: 'sign', round, turn: turn!.no, n, data, ...o }); }
}
async function room(game: string, settings: object, seed: number, friends = 1) {
  let text: string | null = null, skip = 0; const r = memoryRoom({ games, shelf: { get: () => text, set: t => { text = t; } }, random: seeded(seed), now: () => Date.now() + skip, timers: false });
  const link = await r.host.create({ roomId: 'r', name: '방장', game, settings, size: friends + 1, levels: ['mid'] }), me = new Eye(r); await me.say({ type: 'join', v: 2, ...link, device: 'x'.repeat(20) }); const all: Eye[] = [];
  for (let i = 0; i < friends; i++) { await me.say({ type: 'host', action: { do: 'invite', name: `친구${i}` } }); const got = me.got.findLast(m => m.type === 'invited') as { member: string; secret: string }, e = new Eye(r); await e.say({ type: 'join', v: 2, member: got.member, secret: got.secret, device: `y${i}`.repeat(12) }); all.push(e); }
  /** 시간을 건너뛰어 다음 알람까지 간다 */
  const ring = async () => { const at = r.wakeTime(); if (at === null) return; skip = Math.max(skip, at - Date.now() + 5); await r.host.onWake(); };
  for (let i = 0; i < 400 && !(me.view.room.phase === 'playing' && all.every(e => e.view.room.me !== null && e.view.room.dealt.includes(e.view.room.me))); i++) { for (const e of [me, ...all]) if (e.view?.room.phase === 'result') await e.say({ type: 'next' }); await ring(); }
  return { r, me, all, ring };
}

// ---------- 화면 ----------
interface Spot { x: number; y: number; w: number; h: number }
/** 카드가 놓인 곳을 정해 준다. jsdom은 크기를 재지 못한다 */
function place(el: HTMLElement): Spot | null {
  const name = el.dataset?.spot ?? '', [zone, i] = name.split(':'), kids = (e: HTMLElement) => [...e.parentElement!.children].indexOf(e), W = 40, H = 56;
  if (zone === 'fan') return { x: 40 + +i * 44, y: 300, w: W, h: H }; if (zone === 'hand') return { x: 40 + [...document.querySelectorAll('[data-spot^="hand:"]')].indexOf(el) * 44, y: 700, w: W, h: H };
  if (zone === 'board') return { x: 100 + +i * 46, y: 330, w: W, h: H };
  if (zone === 'deck') return { x: 150, y: 420, w: W, h: H }; if (zone === 'pile') return { x: 220, y: 420, w: W, h: H }; if (zone === 'pair') return { x: 150 + +i * 34, y: 240, w: 30, h: 42 }; if (zone === 'me') return { x: 0, y: 640, w: 500, h: 180 };
  if (zone === 'seat') return { x: 40 + +i * 100, y: 80, w: 90, h: 30 }; if (el.className === 'middle') return { x: 0, y: 260, w: 500, h: 200 }; const seat = el.closest?.<HTMLElement>('[data-spot^="seat:"]'); return seat && el.classList.contains('card') ? { x: 40 + +seat.dataset.spot!.slice(5) * 100 + kids(el) * 15, y: 80, w: 24, h: 34 } : null;
}
function show(screen: GameScreen, me: Eye) {
  const { window: w } = new JSDOM(`<div class="game">${screen.frame}</div>`, { pretendToBeVisual: true }), G = globalThis as Record<string, unknown>; Object.assign(G, { document: w.document, window: w, requestAnimationFrame: w.requestAnimationFrame.bind(w), cancelAnimationFrame: w.cancelAnimationFrame.bind(w) });
  w.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) { const b = place(this), [x = 0, y = 0] = this.style.translate.split(' ').map(n => parseFloat(n) || 0); return (b ? { left: b.x + x, top: b.y + y, right: b.x + x + b.w, bottom: b.y + y + b.h, width: b.w, height: b.h } : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }) as DOMRect; };
  const flown: string[] = []; w.HTMLElement.prototype.animate = function (this: HTMLElement) { if (this.className === 'flying') flown.push([...this.querySelectorAll('.card')].map(c => c.getAttribute('aria-label') ?? '뒷면').join('>')); return {} as Animation; };
  w.document.elementsFromPoint = (x, y) => [...w.document.querySelectorAll<HTMLElement>('[data-grip]')].filter(el => { const r = el.getBoundingClientRect(); return x >= r.left && x < r.right && y >= r.top - 40 && y < r.bottom + 40; });
  let online = true; const signs = new SignLink(m => { if (online) void me.say(m); }), acts: object[] = [], drawn = new Map<string, string>(), $ = (q: string) => w.document.querySelector<HTMLElement>(q); let before: Shown<any>['before'] = null, last: View | null = null, key = '';
  const p = (v: View): Shown<any> => ({ room: v.room, view: v.view, m: v.member, host: v.host, solo: false, online: true, before, clockOffset: 0 });
  const redraw = () => { const v = last!; signs.turn(v.room.phase === 'playing' ? { round: v.room.round, turn: v.room.turn!.no } : null); for (const [id, html] of Object.entries(play.draw(p(v)))) if (drawn.get(id) !== html) { const el = w.document.getElementById(id); if (el) { el.innerHTML = html; drawn.set(id, html); } } play.drawn?.(p(v)); };
  const play = screen.open({ act: a => { acts.push(a); if (online) void me.act(a); }, command() {}, toast() {}, redraw, live: null as never, signs });
  const take = (v: View) => { before = last && { room: last.room, view: last.view }; last = v; const k = `${v.room.round}.${v.room.turn?.no}`; if (k !== key) { key = k; play.turned?.(p(v)); } redraw(); play.news?.(p(v)); };
  me.onView = take; me.onSign = m => signs.got(m); take(me.view); me.onSign = m => signs.got(m);
  const finger = (type: string, x: number, y: number, el: Element = w.document.body, id = 1) => { const e = new w.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }); Object.defineProperties(e, { pointerId: { value: id }, pointerType: { value: 'mouse' } }); el.dispatchEvent(e); };
  /** 카드에 손을 대고 점들을 지나간다. 떼지는 않는다 */
  const drag = (el: HTMLElement, ...to: [number, number][]) => { const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; finger('pointerdown', x, y, el); for (const [a, b] of to) finger('pointermove', a, b); };
  return { w, $, all: (q: string) => [...w.document.querySelectorAll<HTMLElement>(q)], acts, flown, finger, drag, play, redraw, net: (yes: boolean) => { online = yes; }, ghosts: () => w.document.querySelectorAll('#cardfx .ghost').length, close: () => { play.close!(); w.close(); } };
}
/** 조건이 될 때까지 친구와 내가 아무렇게나 둔다 */
async function playUntil(game: string, ok: (v: View) => boolean, x: Awaited<ReturnType<typeof room>>, random = seeded(5)) {
  for (let i = 0; i < 900; i++) {
    if (x.me.view.room.phase === 'playing' && ok(x.me.view)) return; if (x.me.view.room.phase === 'result') { for (const e of [x.me, ...x.all]) await e.say({ type: 'next' }); continue; }
    const e = [x.me, ...x.all].find(e => e.view.room.phase === 'playing' && e.view.room.turn!.seats.includes(e.view.room.me!)); if (!e) { await x.ring(); continue; }
    if (game === 'oldmaid') { const v = e.view.view as OldMaidView; await e.act({ type: 'take', at: Math.floor(random() * v.seats[v.from!]!.count) }); } else { const v = e.view.view as OneCardView, c = v.playable.find(c => c[0] !== '7') ?? v.playable[0]; await e.act(c && (v.more || random() < .8) ? { type: 'play', card: c } : { type: 'draw' }); }
  }
  throw new Error('그런 때가 오지 않는다');
}
const myTurn = (v: View) => v.room.turn!.seats.includes(v.room.me!);

test('손짓은 지금 차례인 사람 것만, 정해진 모양으로만 전해지고, 판을 바꾸지 않는다', async () => {
  const x = await room('oldmaid', {}, 4), { me, all: [f] } = x, ok: CardSign = { z: 'fan', i: 1, h: true, t: .5, x: 0, y: 0 }; const rev = () => JSON.stringify([me.view, f.view]), was = rev();
  await me.sign(ok, 1); assert.equal(f.signs.length, 1); assert.deepEqual(f.signs[0].data, ok); assert.equal(f.signs[0].seat, me.view.room.me); assert.equal(me.signs.length, 0, '내 것은 내게 돌아오지 않는다');
  for (const bad of [{ ...ok, card: 'As' }, { ...ok, i: 'As' }, { ...ok, t: 9 }, { ...ok, z: 'As' }, 'As', 3, {}]) await me.sign(bad as object, 2);
  await me.sign(ok, 2, { turn: 999 }); await me.sign(ok, 2, { round: 0 }); const s = new Eye(x.r); await s.say({ type: 'sign', round: me.view.room.round, turn: me.view.room.turn!.no, n: 1, data: ok }); assert.equal(f.signs.length, 1, '지어낸 칸, 지난 차례, 모르는 사람은 버린다'); assert.equal(rev(), was);
  for (let i = 0; i < 200; i++) await f.sign({ ...ok, z: 'hand' }, i + 1); assert.ok(me.signs.length > 20 && me.signs.length <= policy.sign.perSec, `너무 많으면 버린다 ${me.signs.length}`);
  // 원카드에서는 차례가 아닌 사람의 손짓은 전하지 않는다
  const o = await room('onecard', { hand: 5, joker: true, shout: false, many: true, shield: false, bust: 0, finish: 'first' }, 4), [t, w] = myTurn(o.me.view) ? [o.me, o.all[0]] : [o.all[0], o.me]; await w.sign(ok, 1); assert.equal(t.signs.length, 0); await t.sign(ok, 1); assert.equal(w.signs.length, 1);
});

test('도둑잡기: 내 쪽까지 끌어 와야 뽑히고, 도중에 놓거나 끊기면 돌아간다', async () => {
  const x = await room('oldmaid', {}, 7), { me, all: [f] } = x; await playUntil('oldmaid', v => myTurn(v) && (v.view as OldMaidView).hand.length > 2, x); const s = show(oldmaidScreen, me), count = () => (f.view.view as OldMaidView).seats.map(v => v?.count).join(), was = count();
  const fan = (i: number) => s.$(`[data-grip="fan:${i}"]`)!; assert.ok(fan(0));
  // 톡 누르는 것으로는 뽑히지 않는다. 자판으로 누르는 것은 된다(다른 시험에서 본다)
  s.drag(fan(0)); s.finger('pointerup', 60, 328); const tap = new s.w.MouseEvent('click', { bubbles: true, detail: 1 }); let heard = false; s.w.document.addEventListener('click', () => { heard = true; }); fan(0).dispatchEvent(tap); assert.ok(!heard);
  // 옆으로 미끄러지면 손이 옆 카드로 옮겨 간다
  s.drag(fan(0), [80, 330], [105, 330]); await until(() => f.signs.at(-1)?.data && (f.signs.at(-1)!.data as CardSign).i === 1, 1000, '옆 카드'); assert.equal((f.signs.at(-1)!.data as CardSign).h, false); assert.ok(fan(1).classList.contains('touched')); assert.ok(!fan(0).classList.contains('touched'));
  s.finger('pointermove', 110, 400); s.finger('pointermove', 112, 500); assert.equal(s.ghosts(), 1); await until(() => { const d = f.signs.at(-1)!.data as CardSign; return d?.h && d.t > .3 && d.t < .9; }, 1000, '들고 있는 것이 보인다'); assert.ok(s.$('#me')!.classList.contains('goal')); assert.ok(fan(1).classList.contains('lent'));
  s.finger('pointerup', 112, 500); await until(() => s.ghosts() === 0 && !fan(1).classList.contains('lent'), 2000, '돌아가기'); assert.deepEqual(s.acts, []); assert.ok(!s.$('.goal')); await until(() => f.signs.at(-1)!.data === null, 1000, '손을 뗀 소식');
  // 화면이 손가락을 빼앗아 가도 뽑히지 않는다
  s.drag(fan(2), [130, 420], [130, 720]); s.finger('pointercancel', 130, 720); await until(() => s.ghosts() === 0, 2000); assert.deepEqual(s.acts, []);
  // 끊겨 있을 때 놓으면 카드가 돌아오고, 다시 끌 수 있다
  s.net(false); s.drag(fan(0), [60, 420], [100, 700]); s.finger('pointerup', 100, 700); assert.equal(s.acts.length, 1); assert.equal(s.ghosts(), 1); await until(() => s.ghosts() === 0, 4000, '답이 없으면 돌아가기'); assert.equal(count(), was); s.net(true);
  // 끄는 동안 판을 새로 그려도 이어진다
  s.drag(fan(1), [110, 420]); await f.act({ type: 'lift', at: 0 }); assert.equal(s.ghosts(), 1); assert.ok(s.$('.from .up')); s.finger('pointermove', 100, 700); s.flown.length = 0; s.finger('pointerup', 100, 700); await until(() => count() !== was, 1000, '뽑기'); assert.deepEqual(s.acts.at(-1), { type: 'take', at: 1 });
  await until(() => s.flown.length > 0, 1000, '날아오기'); assert.equal(s.ghosts(), 0); await until(() => !s.$('.landing') && !s.$('.flying'), 2500, '내려앉기'); s.close(); assert.equal(document.querySelectorAll('.ghost').length, 0);
});

test('도둑잡기: 뽑히는 사람은 만지는 카드를 자기 손에서 보고, 제 카드를 올리거나 흔든다', async () => {
  const x = await room('oldmaid', {}, 12), { me, all: [f] } = x; await playUntil('oldmaid', v => !myTurn(v) && (v.view as OldMaidView).hand.length > 2, x); const s = show(oldmaidScreen, me), hand = (i: number) => s.$(`[data-grip="hand:${i}"]`)!;
  await f.sign({ z: 'fan', i: 1, h: false, t: 0, x: 0, y: 0 }, 1); await until(() => hand(1).classList.contains('touched') && s.$('[data-spot="fan:1"]')!.classList.contains('touched'), 1000, '어느 카드인지'); await f.sign({ z: 'fan', i: 1, h: true, t: .5, x: 0, y: 0 }, 2); await until(() => s.ghosts() === 1, 1000, '들어 올린 카드');
  await f.sign({ z: 'fan', i: 2, h: false, t: 0, x: 0, y: 0 }, 1); await sleep(60); assert.ok(hand(1).classList.contains('touched'), '늦게 온 옛 손짓은 쓰지 않는다'); assert.equal(s.w.document.querySelector('#cardfx .ghost[aria-label], #cardfx .ghost [aria-label]'), null, '들고 있는 카드가 무엇인지는 없다');
  await until(() => s.ghosts() === 0 && !hand(1).classList.contains('touched'), 3000, '소식이 끊기면 저절로 사라진다');
  // 흔들면 상대에게 보이고, 위로 끌어 놓으면 올라간 채로 남는다. 멀리 끌어도 손을 떠나지 않는다
  s.drag(hand(0), [70, 690], [50, 680], [80, 690]); await until(() => (f.signs.at(-1)?.data as CardSign)?.h, 1000, '흔들기'); assert.equal((f.signs.at(-1)!.data as CardSign).z, 'hand'); assert.ok(Math.abs((f.signs.at(-1)!.data as CardSign).x) < 1.5); s.finger('pointermove', 60, 100); assert.equal(s.ghosts(), 0); s.finger('pointerup', 60, 100); await until(() => (f.view.view as OldMaidView).lifted === 0, 1000, '올리기'); assert.ok(hand(0).classList.contains('up'));
  s.drag(hand(0), [60, 800]); s.finger('pointerup', 60, 800); await until(() => (f.view.view as OldMaidView).lifted === null, 1000, '내리기'); for (const m of [...f.got, ...me.got]) if (m.type === 'sign') assert.ok(!CARD.test(JSON.stringify(m)));
  const pick = async () => { s.flown.length = 0; await f.sign({ z: 'fan', i: 0, h: true, t: .6, x: 0, y: 0 }, 50); await until(() => s.ghosts() === 1, 1000); await f.act({ type: 'take', at: 0 }); }; await pick(); assert.equal(s.ghosts(), 0, '들고 있던 카드가 그대로 날아간다'); await until(() => s.flown.length > 0, 1000); assert.equal(s.flown[0], '뒷면'); s.close();
});

test('원카드: 더미에 놓아야 내지고, 못 내는 카드는 딸려 오지 않고, 더미에서 끌어 와야 먹는다', async () => {
  const set = { hand: 7, joker: true, shout: false, many: true, shield: false, bust: 0, finish: 'first' }, x = await room('onecard', set, 3), { me, all: [f] } = x, V = (v: View) => v.view as OneCardView; const okay = (v: View) => myTurn(v) && !V(v).debt && V(v).playable.some(c => c[0] !== '7') && V(v).playable.length < V(v).hand.length;
  await playUntil('onecard', okay, x); const s = show(onecardScreen, me), v = () => V(me.view), card = (c: string) => s.$(`[data-grip="hand:${c}"]`)!, can = v().playable.find(c => c[0] !== '7')!, no = v().hand.find(c => !v().playable.includes(c))!;
  assert.ok(!s.$('#bar button'), '내기와 먹기 버튼은 없다'); s.drag(card(no), [200, 640], [240, 448]); assert.equal(s.ghosts(), 0); s.finger('pointerup', 240, 448); assert.deepEqual(s.acts, []);
  s.drag(card(can), [200, 640], [200, 560]); assert.equal(s.ghosts(), 1); await until(() => (f.signs.at(-1)?.data as CardSign)?.h, 1000); assert.ok(!CARD.test(JSON.stringify(f.signs))); s.finger('pointerup', 200, 560); await until(() => s.ghosts() === 0, 2000); assert.deepEqual(s.acts, []);
  s.drag(card(can), [200, 640], [240, 448]); await until(() => s.$('.pile .card.over'), 1000, '놓는 자리'); s.finger('pointerup', 240, 448); await until(() => v().top === can, 1000, '내기'); assert.equal(s.ghosts(), 0);
  // 더미에서 내 쪽으로 끌어 오면 먹는다
  await playUntil('onecard', okay, x); s.acts.length = 0; const n = v().hand.length; s.drag(s.$('[data-grip="deck"]')!, [170, 520], [170, 560]); s.finger('pointerup', 170, 560); await until(() => s.ghosts() === 0, 2000); assert.deepEqual(s.acts, []); s.drag(s.$('[data-grip="deck"]')!, [170, 520], [170, 720]); s.finger('pointerup', 170, 720); await until(() => v().hand.length === n + 1, 1000, '먹기');
  // 7은 더미 위에서 무늬를 기다린다
  await playUntil('onecard', q => okay(q) && V(q).playable.some(c => c[0] === '7'), x, seeded(8)); s.acts.length = 0; const seven = () => card(v().playable.find(c => c[0] === '7')!); s.drag(seven(), [200, 600], [240, 448]); s.finger('pointerup', 240, 448); assert.deepEqual(s.acts, []); assert.equal(s.ghosts(), 1); assert.equal(s.all('[data-do=suit]').length, 4); s.play.on.unpick(s.$('[data-do=unpick]')!); await until(() => s.ghosts() === 0, 2000, '취소'); assert.ok(!s.$('[data-do=suit]'));
  s.drag(seven(), [200, 600], [240, 448]); s.finger('pointerup', 240, 448); s.play.on.suit(s.$('[data-do=suit][data-k=h]')!); await until(() => v().top?.[0] === '7' && v().suit === 'h', 1000, '무늬 바꾸기'); assert.equal(s.ghosts(), 0);
  // 끄는 동안 시간이 다 되면 놓친 것이 되고, 카드는 손에 남는다
  await playUntil('onecard', okay, x, seeded(9)); s.acts.length = 0; const c = v().playable.find(c => c[0] !== '7')!, held = card(c); s.drag(held, [200, 640], [200, 560]); assert.equal(s.ghosts(), 1); const turn = me.view.room.turn!.no; await x.ring(); assert.notEqual(me.view.room.turn!.no, turn); await until(() => s.ghosts() === 0, 2000, '시간 초과'); s.finger('pointerup', 240, 448); assert.deepEqual(s.acts, []); assert.ok(v().hand.includes(c)); s.close();
});

test('원카드: 같은 숫자가 남아 있으면 이어서 끌어 내고, 그만 내기를 눌러 넘긴다', async () => {
  const set = { hand: 7, joker: true, shout: false, many: true, shield: false, bust: 0, finish: 'first' }, V = (v: View) => v.view as OneCardView, two = (v: View) => V(v).playable.find(c => !'X7'.includes(c[0]) && V(v).hand.length > 4 && V(v).hand.some(x => x !== c && x[0] === c[0]));
  const x = await room('onecard', set, 21), { me } = x, ready = (v: View) => myTurn(v) && !V(v).debt && !V(v).more && !!two(v); await playUntil('onecard', ready, x, seeded(3)); const s = show(onecardScreen, me), card = (c: string) => s.$(`[data-grip="hand:${c}"]`)!, lay = (c: string) => { s.drag(card(c), [200, 640], [240, 448]); s.finger('pointerup', 240, 448); };
  const a = two(me.view)!, b = V(me.view).hand.find(c => c !== a && c[0] === a[0])!, wrong = V(me.view).hand.find(c => c[0] !== a[0])!; lay(a); await until(() => V(me.view).top === a, 1000, '첫 장'); assert.ok(myTurn(me.view) && V(me.view).more, '차례가 넘어가지 않는다'); assert.ok(s.$('[data-do=stop]')); assert.ok(!s.$('[data-grip=deck][data-do]')); assert.equal(s.$('#bar')!.textContent!.trim(), '그만 내기'); assert.equal(s.$('#bar .clock')!.dataset.limit, '10000');
  s.acts.length = 0; lay(wrong); assert.deepEqual(s.acts, [], '다른 숫자는 이어 낼 수 없다'); await until(() => s.ghosts() === 0, 2000); lay(b); await until(() => V(me.view).top === b, 1000, '이어서 둘째 장');
  await playUntil('onecard', ready, x, seeded(4)); const c = two(me.view)!; lay(c); await until(() => V(me.view).more, 1000); const n = V(me.view).hand.length; s.play.on.stop(s.$('[data-do=stop]')!); await until(() => !V(me.view).more, 1000, '그만 내기'); assert.equal(V(me.view).hand.length, n); s.close();
});

test('AI의 망설임은 화면마다 똑같고, 규격 안에 있고, 카드를 넘어가지 않는다', () => {
  const kinds = new Set<string>(); for (let t = 0; t < 40; t++) for (let ms = 0; ms < 6000; ms += 37) { const m = { seat: t % 8, zone: 'fan' as const, n: 1 + t % 9 }, a = muse(m, 3, t, ms); assert.deepEqual(a, muse(m, 3, t, ms)); if (!a) { kinds.add('쉼'); continue; } assert.ok(games.find(g => g.id === 'oldmaid')!.sign!.safeParse(a).success); assert.ok(a.i < m.n && a.t < .4, '스스로 가져가지는 않는다'); kinds.add(a.h ? '빼 보기' : '대 보기'); }
  assert.equal(kinds.size, 3); assert.equal(muse({ seat: 1, zone: 'fan', n: 0 }, 1, 1, 900), null);
});

test('포커도 같은 엔진으로 나누고 뒤집는다. 남의 카드는 공개되기 전까지 뒷면으로만 난다', async () => {
  const x = await room('poker', { variant: 'holdem', small: 5, big: 10, buyIn: 1000 }, 6), { me, all: [f] } = x, view = (e: Eye) => e.view.view as { hand: { board: string[]; phase: string; legal: { check: boolean } | null; seats: ({ cards: string[] | null } | null)[] } | null } & Record<string, any>;
  const s = show(pokerScreen, me), step = async () => { if (me.view.room.phase === 'result') { for (const e of [me, f]) await e.say({ type: 'next' }); return; } const e = [me, f].find(e => e.view.room.turn?.seats.includes(e.view.room.me!)); if (!e) return x.ring(); await e.act({ type: view(e).legal?.check ? 'check' : 'call' }); };
  const n = me.view.room.round; while (me.view.room.round === n) await step(); s.flown.length = 0; await until(() => s.flown.length >= 4, 1500, '나눠 주기'); assert.equal(s.flown.filter(c => c === '뒷면').length, 2); assert.equal(s.flown.filter(c => c.startsWith('뒷면>')).length, 2, '내 카드는 뒤집히며 온다'); assert.ok(!s.$('[data-grip]'), '포커에서는 끌 것이 없다');
  await until(() => !s.$('.landing')); s.flown.length = 0; while (me.view.room.phase === 'playing') { await step(); await sleep(30); } await until(() => s.flown.length >= 7, 2500, `공용 카드와 공개 ${s.flown}`); await until(() => !s.$('.landing') && !s.$('.flying'), 3000); s.close();
});
