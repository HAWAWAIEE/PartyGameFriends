// 꼬리잡기를 진짜 화면 코드로 해 본다. 혼자서도 하고, 진짜 WebRTC로 이은 폰 여럿으로도 한다.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import wrtc from '@roamhq/wrtc';
import jsQR from 'jsqr';
import { choose, open, playOne, sleep, SOUNDS, submit, until, type Browser } from './browser.ts';
import { wave } from '../src/core/screen/index.ts';

let html = '', js = ''; const all: Browser[] = [], wires: BroadcastChannel[] = [], PAGE = 'https://games.test/poker/', SET = { mode: 'score', seconds: 30, speed: 'mid', bite: true, ink: true, ice: true, flip: true };
before(() => { const out = mkdtempSync(join(tmpdir(), 'pf-')); execSync(`node scripts/build.ts ${out}`); html = readFileSync(`${out}/site/index.html`, 'utf8'); js = readFileSync(`${out}/site/main.js`, 'utf8'); });
after(() => { for (const w of wires) w.close(); for (const b of all) b.close(); setTimeout(() => process.exit(), 300).unref(); });
class Wire extends BroadcastChannel { constructor(n: string) { super(n); wires.push(this); } }
const visit = (url = PAGE, prefs: object | null = null) => { const b = open(html, js, url, prefs ? Object.fromEntries([['prefs', JSON.stringify(prefs)]].flatMap(([k, v]) => ['', 'pgf.', 'partygamefriends.'].map(p => [p + k, v]))) : undefined, { BroadcastChannel: Wire, RTCPeerConnection: function (o: RTCConfiguration) { return new wrtc.RTCPeerConnection(o); } }); all.push(b); return b; };
const doc = (b: Browser) => b.dom.window.document, el = (b: Browser, id: string) => doc(b).getElementById(id), left = (b: Browser) => { const m = el(b, 'tails-left')?.textContent?.match(/(\d+):(\d+)/); return m ? +m[1] * 60 + +m[2] : null; };
function point(b: Browser, type: string, target: Element, x: number, y: number) { const e = new b.dom.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }); Object.defineProperty(e, 'pointerId', { value: 1 }); target.dispatchEvent(e); }
const swipe = (b: Browser, dx: number, dy: number) => { const c = el(b, 'tails')!; point(b, 'pointerdown', c, 100, 100); point(b, 'pointermove', c, 100 + dx, 100 + dy); point(b, 'pointerup', c, 100 + dx, 100 + dy); };
function look(b: Browser): string {
  const svg = doc(b).querySelector('svg.qr')!, n = +svg.getAttribute('viewBox')!.split(' ')[2], k = 5, px = new Uint8ClampedArray(n * k * n * k * 4).fill(255);
  for (const [, x, y, w] of svg.querySelector('path')!.getAttribute('d')!.matchAll(/M(\d+) (\d+)h(\d+)/g)) for (let i = +y * k; i < (+y + 1) * k; i++) for (let j = +x * k; j < (+x + +w) * k; j++) px.fill(0, (i * n * k + j) * 4, (i * n * k + j) * 4 + 3); return jsQR(px, n * k, n * k)!.data;
}
/** 화면을 가리거나 되돌린다 */
const hide = (b: Browser, yes: boolean) => { Object.defineProperty(doc(b), 'hidden', { configurable: true, value: yes }); doc(b).dispatchEvent(new b.dom.window.Event('visibilitychange')); };
async function enter(h: Browser, name: string) {
  if (!el(h, 'qr')) { h.click('menu'); h.click('near-open'); } await until(() => doc(h).querySelector('#qr svg'), 5000, '방장의 QR'); const url = look(h), g = visit(url); await until(() => el(g, 'name')); submit(g, 'name', name);
  await until(() => doc(g).querySelector('svg.qr'), 5000, '친구의 QR'); submit(h, 'near-text', look(g)); await until(() => doc(g).querySelector('.game'), 8000, name + ' 입장'); await until(() => doc(h).querySelector('#qr svg') && look(h) !== url, 5000, '다음 QR'); return g;
}

test('소리마다 길이가 달라서 시험이 구분할 수 있다', () => { const n = SOUNDS.map(s => wave(s, 48000).length); assert.equal(new Set(n).size, n.length); });
test('혼자: 고르고, 세고, 밀어서 꺾고, 메뉴를 열면 멈추고, 끝나면 순위가 나온다', async () => {
  const b = visit(PAGE, { name: '나', game: 'tails', size: 4, levels: ['low'], settings: { tails: SET } }); await until(() => doc(b).querySelector('[data-what=mode]')); choose(b, 'mode', 'solo'); assert.match(b.text(), /Arcade ?꼬리잡기/); b.click('same'); assert.ok(!/질주/.test(b.text())); for (const t of ['꼬리 뺏기', '먹물', '얼음', '거꾸로', '점수 내기', '시간']) assert.match(b.text(), new RegExp(t)); b.click('solo');
  await until(() => el(b, 'tails-count')?.textContent === '3', 5000, '3'); await until(() => el(b, 'tails-count')!.textContent === '' && left(b) !== null && left(b)! < 30, 6000, '시작'); assert.equal(doc(b).querySelectorAll('#tails-scores span').length, 4); assert.ok(b.wrote.includes('나'));
  for (let i = 0; i < 6; i++) { swipe(b, i % 2 ? 40 : 0, i % 2 ? 0 : 40); await sleep(170); } assert.equal(doc(b).querySelectorAll('.keys [data-turn]').length, 2); for (const way of [-1, 1, 1, -1]) { const key = doc(b).querySelector(`[data-turn="${way}"]`)!; point(b, 'pointerdown', key.querySelector('path')!, 5, 5); assert.ok(key.classList.contains('on')); point(b, 'pointerup', key, 5, 5); assert.ok(!key.classList.contains('on')); await sleep(150); }
  assert.ok(doc(b).querySelector<HTMLButtonElement>('[data-use]')!.disabled); b.click('menu'); await sleep(200); const at = left(b)!; await sleep(1500); assert.ok(at - left(b)! <= 1, '메뉴를 열면 멈춘다'); b.click('close'); await until(() => /[123]/.test(el(b, 'tails-count')!.textContent!), 2000, '다시 세기'); b.click('help'); assert.match(b.text(), /방해하기/); assert.ok(!/내 차례/.test(b.text())); b.click('close');
  await until(() => { const u = doc(b).querySelector<HTMLButtonElement>('[data-use]:not(:disabled)'); if (u && /먹물|얼음|거꾸로/.test(u.textContent!)) { point(b, 'pointerdown', u, 5, 5); point(b, 'pointerup', u, 5, 5); } if (left(b)! % 3 === 0) swipe(b, left(b)! % 2 ? 30 : -30, 0); return doc(b).querySelectorAll('.ranks li').length === 4; }, 50_000, '순위'); assert.match(b.text(), /1등/); assert.ok(b.has('next')); assert.ok(b.played.includes('tails.win') || b.played.includes('tails.end')); b.click('next'); await until(() => el(b, 'tails-count')!.textContent === '3' && !doc(b).querySelector('.ranks'), 3000, '다음 판');
  b.click('menu'); b.click('flip', 'off'); b.click('end'); b.click('end'); await sleep(200); assert.ok(!doc(b).querySelector('.sheet')); assert.deepEqual(b.errors, []);
});
test('데스매치: 탈락하면 구경하고, 끝까지 남은 순서로 나온다', async () => {
  const b = visit(PAGE, { name: '나', game: 'tails', size: 5, levels: ['mid'], settings: { tails: { ...SET, mode: 'score' } } }); await until(() => doc(b).querySelector('[data-what=mode]')); choose(b, 'mode', 'solo'); choose(b, 'game', 'tails'); assert.match(b.text(), /어떻게 겨룰까요/); choose(b, 'match', 'death'); choose(b, 'size', '5'); assert.match(b.text(), /AI는 얼마나/, '데스매치는 시간을 묻지 않는다'); b.click('onward'); assert.match(b.text(), /데스매치/); assert.ok(!/시간/.test(b.text())); b.click('solo');
  await until(() => /5명 남음/.test(el(b, 'tails-left')?.textContent ?? ''), 5000, '남은 사람 수'); assert.match(b.text(), /데스매치/); await until(() => el(b, 'tails-count')!.textContent === '', 6000);
  await until(() => /탈락했어요/.test(b.text()) || doc(b).querySelector('.ranks li'), 60_000, '벽에 박기'); if (!doc(b).querySelector('.ranks li')) { assert.ok(!doc(b).querySelector('.keys')); const n = b.wrote.length; await sleep(300); assert.ok(b.wrote.length > n || n >= 490, '탈락해도 판이 계속 보인다'); }
  await until(() => doc(b).querySelectorAll('.ranks li').length === 5, 40_000, '순위'); assert.match(doc(b).querySelector('.ranks li')!.textContent!, /1등.*(끝까지 남음|초 버팀)/); assert.match(b.text(), /초 버팀/); b.click('menu'); assert.ok(!/1분/.test(b.text())); b.click('match', 'score'); await until(() => /1분/.test(b.text()), 2000, '점수 내기로 바꾸면 시간이 나온다'); assert.deepEqual(b.errors, []);
});
test('다섯이 같은 와이파이에서: 모두 같은 판을 보고, 자리를 비우면 AI가 맡고, 카드 게임으로 바꿨다 돌아온다', async () => {
  const h = visit(PAGE, { name: '방장', game: 'tails', size: 6, levels: ['mid'], settings: { tails: SET } }); await until(() => doc(h).querySelector('[data-what=mode]')); choose(h, 'mode', 'friends'); choose(h, 'friends', 'near'); choose(h, 'near', 'make'); h.click('same'); h.click('near-make'); await until(() => el(h, 'qr'), 5000, '친구 부르기 창');
  const who = ['지훈', '서연', '민수', '하늘'], g: Browser[] = []; for (const n of who) g.push(await enter(h, n)); const five = [h, ...g]; h.click('near-close');
  const inPlay = (b: Browser) => !!doc(b).querySelector('.keys'), each = () => { for (const b of five) { if (b.has('next')) b.click('next'); const n = Math.random(); if (inPlay(b) && n < .1) swipe(b, n < .05 ? 40 : -40, 0); else if (inPlay(b) && n < .15) swipe(b, 0, 40); } };
  // 새 판을 막 받은 순간에는 앞 판의 마지막 장면(0초)이 한 번 더 보일 수 있어서, 시간이 넉넉한지도 본다
  await until(() => { each(); return five.every(inPlay) && five.every(b => el(b, 'tails-count')!.textContent === '' && (left(b) ?? 99) < 29 && left(b)! > 15); }, 60_000, '다섯이 함께 시작'); const lefts = five.map(b => left(b)!); assert.ok(Math.max(...lefts) - Math.min(...lefts) <= 1, lefts.join());
  assert.equal(doc(h).querySelectorAll('#tails-scores span').length, 6); for (const b of five) for (const n of ['방장', ...who]) await until(() => el(b, 'tails-scores')!.textContent!.includes(n), 1000, `${n}: ${el(b, 'tails-scores')!.textContent}`);
  // 한 명이 다른 앱에 갔다 와도 판은 계속되고 돌아오면 이어서 한다
  hide(g[0], true); const t = left(h)!; await sleep(2500); assert.ok(left(h)! < t, '남은 사람은 계속한다'); hide(g[0], false); await sleep(600); assert.ok(Math.abs(left(g[0])! - left(h)!) <= 1, `${left(g[0])} ${left(h)}`);
  // 방장이 가면 모두 기다린다
  hide(h, true); await until(() => /기다리고 있어요/.test(el(g[1], 'tails-count')!.textContent!), 3000, '기다림'); const s = left(g[1])!; await sleep(1500); assert.equal(left(g[1]), s); hide(h, false); await until(() => left(g[1])! < s, 6000, '이어서');
  await until(() => { for (const b of five) if (inPlay(b) && Math.random() < .1) swipe(b, Math.random() < .5 ? 40 : -40, 0); return five.every(b => doc(b).querySelectorAll('.ranks li').length === 6); }, 50_000, '모두 순위를 봄'); const rank = five.map(b => [...doc(b).querySelectorAll('.ranks li')].map(x => x.textContent).join('|')); assert.equal(new Set(rank).size, 1, '모두 같은 순위');
  h.click('menu'); assert.ok(!g[1].has('game')); h.click('game', 'oldmaid'); h.click('close'); await until(() => { for (const b of five) playOne(b, Math.random); return five.every(b => !!doc(b).querySelector('.g-oldmaid')); }, 30_000, '도둑잡기로'); await sleep(500);
  h.click('menu'); h.click('game', 'tails'); h.click('close'); await until(() => { for (const b of five) playOne(b, Math.random); return five.every(b => !!doc(b).querySelector('.g-tails')); }, 90_000, '꼬리잡기로'); for (const b of five) assert.deepEqual(b.errors, []);
});
