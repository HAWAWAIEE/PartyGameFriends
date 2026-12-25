// 꼬리잡기의 버튼: 정해 둔 장면을 보여 주고, 누르면 무엇이 나가는지 본다
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import type { LiveScene, Shown } from '../src/core/screen/index.ts';
import { tailsScreen } from '../src/games/arcade/tails/screen/index.ts';
import { policy } from '../src/games/arcade/tails/policy.ts';
import { World } from '../src/games/arcade/tails/world.ts';
import type { Settings, TailsView } from '../src/games/arcade/tails/contracts.ts';
import { seeded } from './oracle.ts';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
after(() => { setTimeout(() => process.exit(), 200).unref(); });
function pad(settings: Settings) {
  const { window: w } = new JSDOM(`<div class="game g-tails">${tailsScreen.frame}</div>`, { pretendToBeVisual: true }), G = globalThis as Record<string, unknown>; Object.assign(G, { document: w.document, requestAnimationFrame: w.requestAnimationFrame.bind(w), cancelAnimationFrame: w.cancelAnimationFrame.bind(w), HTMLInputElement: w.HTMLInputElement, devicePixelRatio: 1 }); w.HTMLCanvasElement.prototype.getContext = (() => null) as never;
  const world = new World([{ seat: 0, brain: null }, { seat: 1, brain: null }], settings, seeded(2)), sent: object[] = [], seat = (i: number) => ({ seat: i, name: `사람${i}`, kind: 'human', offline: false, away: false, out: false, next: null });
  const p = { room: { phase: 'playing', round: 1, me: 0, dealt: [0, 1], seats: [seat(0), seat(1)], settings, turn: { live: true, seats: [0, 1] }, log: [] }, view: { scores: null, record: { rounds: 0, wins: 0, catches: 0, best: 0 } }, m: { seated: true, ready: false }, host: null, solo: true, online: true, before: null, clockOffset: 0 } as unknown as Shown<TailsView>;
  const put = () => { for (const [id, html] of Object.entries(play.draw(p))) w.document.getElementById(id)!.innerHTML = html; }, play = tailsScreen.open({ act() {}, command() {}, toast() {}, redraw: () => put(), signs: { show() {}, all: () => [] }, live: { press: i => void sent.push(i), now: <F>() => ({ data: world.frame() as F, tick: world.tick, hold: 0, wait: false }) satisfies LiveScene<F> } }); put();
  const at = (type: string, el: Element, id = 1) => { const e = new w.MouseEvent(type, { bubbles: true, cancelable: true }); Object.defineProperty(e, 'pointerId', { value: id }); el.dispatchEvent(e); }, $ = (q: string) => w.document.querySelector<HTMLElement>(q)!; return { w, world, sent, at, $, play };
}
test('갖고 있는 아이템이 버튼에 보이고, 꺾기 버튼을 누른 채로도 쓸 수 있다', async () => {
  const { w, world, sent, at, $, play } = pad({ ...policy.settings, mode: 'score' }), use = () => $('[data-use]') as HTMLButtonElement; await sleep(60); assert.ok(use().disabled); at('pointerdown', use()); assert.deepEqual(sent, []);
  world.snakes[0].held = 3; await sleep(60); assert.ok(!use().disabled); assert.match(use().textContent!, /얼음/); at('pointerdown', $('[data-turn="-1"]'), 1); at('pointerdown', use().querySelector('svg')!, 2); at('pointerup', use(), 2); assert.deepEqual(sent, [{ turn: -1 }, { use: true }]); assert.ok($('[data-turn="-1"]').classList.contains('on'));
  world.input(0, { use: true }); await sleep(60); assert.ok(use().disabled); assert.ok(world.snakes[1].ice > 0);
  // 누른 채로 옆 키로 미끄러지기
  w.document.elementFromPoint = () => $('[data-turn="1"]'); at('pointermove', $('[data-turn="-1"]'), 1); assert.deepEqual(sent.at(-1), { turn: 1 }); assert.ok(!$('[data-turn="-1"]').classList.contains('on')); at('pointerup', $('[data-turn="1"]'), 1); assert.ok(!$('[data-turn="1"]').classList.contains('on')); const n = sent.length; at('pointermove', $('[data-turn="-1"]'), 1); assert.equal(sent.length, n);
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { code: 'ArrowLeft', bubbles: true })); assert.deepEqual(sent.at(-1), { turn: -1 }); 
  // 밀기: 한 번 밀면 한 번, 떼지 않고 반대로 밀면 반대로, 위아래는 아무 일도 없다
  const c = $('canvas'), swipe = (...points: [number, number][]) => { const from = sent.length; points.forEach(([x, y], i) => { const e = new w.MouseEvent(i ? 'pointermove' : 'pointerdown', { bubbles: true, cancelable: true, clientX: x, clientY: y }); Object.defineProperty(e, 'pointerId', { value: 7 }); c.dispatchEvent(e); }); at('pointerup', c, 7); return sent.slice(from); };
  assert.deepEqual(swipe([100, 100], [80, 100], [60, 102], [10, 104]), [{ turn: -1 }]); assert.deepEqual(swipe([100, 100], [130, 100], [160, 100], [135, 100]), [{ turn: 1 }, { turn: -1 }]); assert.deepEqual(swipe([100, 100], [104, 160], [98, 220]), []); play.close!();
});
test('탈락하면 버튼 대신 구경한다고 나오고, 아이템을 다 끄면 버튼이 없다', async () => {
  const a = pad({ ...policy.settings, mode: 'death' }); a.world.snakes[0].alive = false; a.world.snakes[0].out = 5; await sleep(60); assert.ok(!a.$('.keys')); assert.match(a.$('#bar').textContent!, /구경/); assert.match(a.$('#tails-left').textContent!, /1명 남음/); a.play.close!();
  const b = pad({ ...policy.settings, ink: false, ice: false, flip: false }); assert.ok(!b.$('[data-use]') && b.$('.keys')); b.play.close!();
});
