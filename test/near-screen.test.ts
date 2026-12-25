// 같은 와이파이 방을 화면 버튼과 QR로 처음부터 끝까지 해 본다. QR은 그림을 다시 읽어서 쓴다.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import wrtc from '@roamhq/wrtc';
import jsQR from 'jsqr';
import { choose, open, playOne, setUp, submit, until, type Browser } from './browser.ts';

let html = '', js = ''; const all: Browser[] = [];
before(() => { const out = mkdtempSync(join(tmpdir(), 'pf-')); execSync(`node scripts/build.ts ${out}`); html = readFileSync(`${out}/site/index.html`, 'utf8'); js = readFileSync(`${out}/site/main.js`, 'utf8'); });
after(() => { for (const w of wires) w.close(); for (const b of all) b.close(); setTimeout(() => process.exit(), 300).unref(); });
const PAGE = 'https://games.test/poker/', lines = new Map<Browser, RTCPeerConnection[]>();
/** 같은 브라우저의 창끼리 쓰는 통로 */
const wires: BroadcastChannel[] = []; class Wire extends BroadcastChannel { constructor(n: string) { super(n); wires.push(this); } }
const visit = (url = PAGE, storage?: Record<string, string>) => {
  const made: RTCPeerConnection[] = [], b = open(html, js, url, storage, { BroadcastChannel: Wire, RTCPeerConnection: function (o: RTCConfiguration) { const pc = new wrtc.RTCPeerConnection(o) as RTCPeerConnection; made.push(pc); return pc; } }); all.push(b); lines.set(b, made); return b;
};
/** 페이지를 닫으면 브라우저가 연결도 닫는다 */
const quit = (b: Browser) => { b.close(); for (const l of lines.get(b)!) l.close(); };
const doc = (b: Browser) => b.dom.window.document, storage = (b: Browser) => Object.fromEntries(Object.entries({ ...b.dom.window.localStorage })) as Record<string, string>;
const names = (b: Browser) => [...doc(b).querySelectorAll('.pod .name span')].map(x => x.textContent), hand = (b: Browser) => +(b.text().match(/([\d,]+)번째 판/)?.[1].replace(',', '') ?? 0);
/** 화면에 그려진 QR 그림을 점으로 바꿔 카메라처럼 읽는다 */
function look(b: Browser): string {
  const svg = doc(b).querySelector('svg.qr')!, n = +svg.getAttribute('viewBox')!.split(' ')[2], k = 5, px = new Uint8ClampedArray(n * k * n * k * 4).fill(255);
  for (const [, x, y, w] of svg.querySelector('path')!.getAttribute('d')!.matchAll(/M(\d+) (\d+)h(\d+)/g)) for (let i = +y * k; i < (+y + 1) * k; i++) for (let j = +x * k; j < (+x + +w) * k; j++) px.fill(0, (i * n * k + j) * 4, (i * n * k + j) * 4 + 3);
  assert.ok(n < 75, `QR 한 변이 ${n}칸이면 폰으로 찍기 어렵다`); return jsQR(px, n * k, n * k)!.data;
}
async function enter(h: Browser, name: string, kept?: Record<string, string>, byLink = false) {
  if (!doc(h).getElementById('qr')) { h.click('menu'); h.click('near-open'); } await until(() => doc(h).querySelector('#qr svg'), 5000, '방장의 QR'); const url = look(h); assert.ok(url.startsWith(PAGE + '#n'));
  const g = visit(url, kept); assert.equal(g.dom.window.location.hash, '', '주소창에 남기지 않는다'); if (!kept) { await until(() => doc(g).getElementById('name')); submit(g, 'name', name); }
  await until(() => doc(g).querySelector('svg.qr'), 5000, '친구의 QR'); const answer = look(g); assert.ok(answer.startsWith(PAGE + '#a')); if (byLink) { const t = visit(answer); await until(() => /방장 화면으로 전했어요/.test(t.text()), 4000, '답 링크'); t.close(); } else submit(h, 'near-text', answer);
  await until(() => doc(g).getElementById('felt'), 8000, name + ' 입장'); await until(() => doc(h).querySelector('#qr svg') && look(h) !== url, 5000, '다음 친구용 QR'); return g;
}

test('방장과 친구 둘이 QR만으로 모여 치고, 방장이 다시 열어도 이어진다', async () => {
  let h = visit(); await until(() => doc(h).querySelector('[data-what=mode]')); choose(h, 'mode', 'friends'); choose(h, 'friends', 'near'); assert.match(h.text(), /같은 와이파이에 연결/);
  choose(h, 'near', 'make'); choose(h, 'game', 'poker'); choose(h, 'variant', 'holdem'); choose(h, 'size', '4'); choose(h, 'blinds', '5/10'); choose(h, 'buyin', '1000'); h.click('onward'); submit(h, 'name', '방장'); assert.match(h.text(), /이대로 방을 만들까요/); assert.ok(!doc(h).getElementById('roomkey')); h.click('near-make'); await until(() => doc(h).getElementById('qr'), 5000, '친구 부르기 창');
  const a = await enter(h, '지훈'), b = await enter(h, '서연', undefined, true); submit(h, 'near-text', '안녕'); await until(() => /우리 게임의 코드가 아니에요/.test(h.text())); h.click('near-close');
  await until(() => { for (const x of [h, a, b]) playOne(x, Math.random); return hand(h) >= 4 && names(h).includes('지훈') && names(h).includes('서연') && hand(a) === hand(h) && hand(b) === hand(h); }, 90000, '함께 4번째 판');
  assert.equal(doc(h).querySelectorAll('.pod em').length, 1, '나머지 한 자리만 AI'); assert.ok(names(a).includes('방장'));
  h.click('menu'); assert.match(h.text(), /QR로 친구 부르기/); assert.ok(!h.has('copy') && !h.has('reissue') && !h.has('copy-mine')); h.click('close'); a.click('menu'); assert.ok(!a.has('near-open') && !a.has('end')); a.click('close');
  // 방장이 페이지를 닫았다가 다시 연다
  const kept = storage(h), n = hand(h); quit(h); await until(() => /다시 연결하는 중/.test(a.text()), 15000, '끊김 표시'); h = visit(PAGE, kept); await until(() => doc(h).querySelector('[data-what=mode]')); choose(h, 'mode', 'friends'); choose(h, 'friends', 'near'); h.click('near-resume');
  await until(() => hand(h) >= n, 5000, '방 이어 열기'); const a2 = await enter(h, '지훈', storage(a)); h.click('near-close'); await until(() => { for (const x of [h, a2]) playOne(x, Math.random); return hand(h) >= n + 1 && hand(a2) === hand(h); }, 60000, '이어서 한 판');
  assert.equal(names(h).filter(x => x === '지훈').length, 1, '같은 자리로 돌아온다'); for (const x of [h, a, b, a2]) assert.deepEqual(x.errors, []);
});
test('셋이 같은 와이파이에서 도둑잡기를 하다가 원카드로 바꾼다', async () => {
  const h = visit(); await until(() => doc(h).querySelector('[data-what=mode]')); choose(h, 'mode', 'friends'); choose(h, 'friends', 'near'); choose(h, 'near', 'make'); choose(h, 'game', 'oldmaid'); choose(h, 'size', '3'); h.click('onward'); submit(h, 'name', '방장'); h.click('near-make'); await until(() => doc(h).getElementById('qr'), 5000, '친구 부르기 창');
  const a = await enter(h, '지훈'), b = await enter(h, '서연'), all = [h, a, b]; h.click('near-close'); const ends = new Set<string>(), did = new Set<string>();
  const go = (ok: () => boolean, what: string) => until(() => { for (const x of all) { const w = playOne(x, Math.random); if (w) did.add(w); const t = x.text().match(/도둑은 [^ ]+ 님|내가 도둑이에요|내가 1등이에요|[^ ]+ 님이 1등/)?.[0]; if (t) ends.add(t); } return ok(); }, 60000, what);
  await go(() => names(h).includes('지훈') && names(h).includes('서연'), '둘 다 앉기'); assert.equal(doc(h).querySelectorAll('.pod em').length, 0, 'AI 없이 셋이서'); const n = hand(h); await go(() => all.every(x => hand(x) >= n + 2), '도둑잡기 두 판'); assert.ok(ends.has('내가 도둑이에요') && [...ends].some(x => x.startsWith('도둑은')), [...ends].join()); assert.ok(did.has('lift') || did.has('mix'));
  h.click('menu'); h.click('game', 'onecard'); h.click('close'); await go(() => all.every(x => !!doc(x).querySelector('.g-onecard')), '원카드로'); const k = hand(h); await go(() => all.every(x => hand(x) >= k + 2), '원카드 두 판'); assert.ok(ends.has('내가 1등이에요')); assert.ok(did.has('play'));
  a.click('menu'); assert.ok(!a.has('game'), '친구는 게임을 못 바꾼다'); a.click('close'); for (const x of all) assert.deepEqual(x.errors, []);
});
test('폰끼리 이을 수 없는 페이지에서는 혼자 치기만 된다고 말한다', async () => {
  const b = open(html, js, PAGE, undefined, { RTCPeerConnection: wrtc.RTCPeerConnection, claude: {} }); all.push(b); await until(() => doc(b).querySelector('[data-what=mode]')); choose(b, 'mode', 'friends'); choose(b, 'friends', 'near'); assert.match(b.text(), /크롬으로 열어 주세요/); assert.ok(!b.has('near-scan'));
  const c = visit(PAGE + '#a' + 'x'.repeat(100)); await until(() => /방장이 찍을 QR이에요/.test(c.text()));
});
