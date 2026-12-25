// 인터넷 링크 없이, 받은 게임 파일만으로: 방장이 파일을 메신저로 보내고, 친구가 그 파일을 열어 답을 보내면 함께 친다.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { createHash, randomBytes, webcrypto } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import wrtc from '@roamhq/wrtc';
import { JSDOM, VirtualConsole } from 'jsdom';
import { sha256 } from '../src/core/host/sha256.ts';
import { noMail } from './mailman.ts';
import { choose, playOne, submit, until, type Browser } from './browser.ts';

const all: { b: Browser; lines: RTCPeerConnection[] }[] = []; after(() => { for (const x of all) { x.b.close(); for (const l of x.lines) l.close(); } setTimeout(() => process.exit(), 300).unref(); });
/** 폰에서 파일을 연 것처럼: file 주소, 안전하지 않은 페이지, 카메라도 crypto.subtle도 클립보드도 없음. 파일 안의 스크립트를 그대로 돌린다 */
const ANDROID = 'file:///storage/emulated/0/Download/PartyGameFriends.html';
/** 아이폰: 단축어가 파일을 통째로 주소에 담아 사파리로 연 것. 저장소도 없고 주소에 파일이 다 들어 있다 */
const iphone = (html: string) => 'data:text/html;base64,' + Buffer.from(html).toString('base64');
type How = 'share' | 'none' | 'photo';
interface Photo { width: number; height: number; px: Uint8ClampedArray }
/** 상대 화면의 QR을 카메라 앱으로 찍은 사진. 어두운 배경 가운데에 화면이 있고, 전체의 절반쯤만 QR이다 */
function snap(from: Browser): Photo {
  const svg = from.dom.window.document.querySelector('svg.qr')!, n = +svg.getAttribute('viewBox')!.split(' ')[2], width = 1500, height = 2000, side = 800, dark = new Set<number>(), px = new Uint8ClampedArray(width * height * 4).fill(70);
  for (const [, x, y, w] of svg.querySelector('path')!.getAttribute('d')!.matchAll(/M(\d+) (\d+)h(\d+)/g)) for (let i = 0; i < +w; i++) dark.add(+y * n + +x + i);
  for (let i = 0; i < side; i++) for (let j = 0; j < side; j++) px.fill(dark.has(Math.floor(i * n / side) * n + Math.floor(j * n / side)) ? 30 : 225, ((i + 520) * width + j + 330) * 4, ((i + 520) * width + j + 330) * 4 + 4);
  return { width, height, px };
}
/** jsdom에는 그림판이 없다. 사진을 줄여 옮기고 점을 돌려주는 만큼만 대신한다 */
const pen = (canvas: { width: number; height: number }) => { let px = new Uint8ClampedArray(); return {
  drawImage: (p: Photo, sx: number, sy: number, sw: number, sh: number, _x: number, _y: number, w: number, h: number) => { px = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) { const at = (Math.floor(sy + (i + .5) * sh / h) * p.width + Math.floor(sx + (j + .5) * sw / w)) * 4; for (let c = 0; c < 4; c++) px[(i * w + j) * 4 + c] = p.px[at + c]; } },
  getImageData: () => ({ data: px, width: canvas.width, height: canvas.height }),
}; };
function takePhoto(b: Browser, photo: Photo | null) {
  const w = b.dom.window, input = w.document.getElementById('photo') as HTMLInputElement; assert.ok(!input.closest('label')!.hidden, '사진 버튼이 보인다'); assert.equal(input.getAttribute('capture'), 'environment');
  Object.defineProperty(input, 'files', { value: [photo ?? 'broken'], configurable: true }); input.dispatchEvent(new w.Event('change', { bubbles: true }));
}
function openFile(html: string, share: How, url = ANDROID) {
  const errors: string[] = [], lines: RTCPeerConnection[] = [], sent: { text?: string; files?: File[] }[] = [], vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/Not implemented/.test(String(e))) errors.push(String(e)); });
  const dom = new JSDOM(html.replace(/<link rel="stylesheet"[^>]*>/g, ''), { url, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
    const x = w as unknown as Record<string, unknown>; x.TextEncoder = TextEncoder; x.TextDecoder = TextDecoder; x.WebSocket = noMail(w.WebSocket as unknown as typeof WebSocket); x.structuredClone = structuredClone; x.Uint8Array = Uint8Array; x.Uint32Array = Uint32Array; Object.defineProperty(w, 'crypto', { value: { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) } });
    x.RTCPeerConnection = function (o: RTCConfiguration) { const pc = new wrtc.RTCPeerConnection(o) as RTCPeerConnection; lines.push(pc); return pc; }; x.createImageBitmap = async (p: Photo | string) => { if (typeof p === 'string') throw new Error('그림이 아님'); return { ...p, close() {} }; }; w.HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) { return pen(this); } as never; (w.HTMLElement.prototype as unknown as { animate: unknown }).animate = () => ({});
    if (share === 'share') { Object.defineProperty(w.navigator, 'share', { value: async (d: object) => { sent.push(d); } }); Object.defineProperty(w.navigator, 'canShare', { value: () => true }); }
    if (share === 'none') w.document.execCommand = () => { sent.push({ text: w.document.querySelector('textarea')!.value }); return true; };
  } });
  const w = dom.window, has = (k: string) => w.document.querySelector<HTMLElement>(`[data-do="${k}"]`);
  const b: Browser = { dom, errors, played: [], wrote: [], text: () => w.document.getElementById('app')!.textContent!.replace(/\s+/g, ' '), has, click: (k, v) => { const el = v ? w.document.querySelector<HTMLElement>(`[data-do="${k}"][data-k="${v}"]`) : has(k); if (!el) throw new Error('버튼 없음: ' + k + ' / ' + b.text().slice(0, 300)); el.click(); }, close: () => w.close() };
  all.push({ b, lines }); return { b, sent };
}

test('자체 SHA-256은 표준과 같다', () => { for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000]) { const b = randomBytes(n); assert.equal(Buffer.from(sha256(b)).toString('hex'), createHash('sha256').update(b).digest('hex'), String(n)); } });

for (const [share, apple] of [['share', false], ['none', false], ['photo', false], ['share', true], ['photo', true]] as const) test(`게임 파일만으로 모인다: ${share === 'share' ? '공유 창으로 파일을 보냄' : share === 'none' ? '공유 창이 없어 글로 복사함' : 'QR을 서로 사진으로 찍음'}${apple ? ', 친구는 아이폰 단축어로 엶' : ''}`, async () => {
  const out = mkdtempSync(join(tmpdir(), 'pf-')); execSync(`node scripts/build.ts ${out}`); const game = readFileSync(`${out}/PartyGameFriends.html`, 'utf8'); assert.ok(!/<script[^>]+src=/.test(game));
  const { b: h, sent } = openFile(game, share), hd = h.dom.window.document; await until(() => hd.querySelector('[data-what=mode]')); assert.ok(!/가상 칩/.test(h.text()));
  choose(h, 'mode', 'friends'); choose(h, 'friends', 'near'); choose(h, 'near', 'make'); choose(h, 'game', 'poker'); choose(h, 'variant', 'holdem'); choose(h, 'size', '3'); choose(h, 'blinds', '5/10'); choose(h, 'buyin', '1000'); h.click('onward'); submit(h, 'name', '방장'); h.click('near-make'); await until(() => hd.querySelector('#qr svg'), 6000, '방장의 QR');
  let g: ReturnType<typeof openFile>, gd: Document;
  if (share === 'share') {
    h.click('near-file'); await until(() => sent.length && /보냈어요/.test(h.text())); const file = sent[0].files![0]; assert.equal(file.name, 'PartyGameFriends.html'); assert.equal(file.type, 'text/html');
    const html = await new Promise<string>(ok => { const r = new h.dom.window.FileReader(); r.onload = () => ok(r.result as string); r.readAsText(file); }); assert.ok(html.length > game.length - 100, '게임이 통째로 들어 있다'); g = openFile(html, share, apple ? iphone(html) : ANDROID); gd = g.b.dom.window.document;
    await until(() => gd.getElementById('name'), 5000, '열자마자 참가 화면');
  } else if (share === 'photo') {
    g = openFile(game, share, apple ? iphone(game) : ANDROID); gd = g.b.dom.window.document; await until(() => gd.querySelector('[data-what=mode]')); choose(g.b, 'mode', 'friends'); choose(g.b, 'friends', 'near'); choose(g.b, 'near', 'join'); await until(() => !gd.getElementById('shoot')!.hidden);
    takePhoto(g.b, null); await until(() => /못 읽었어요/.test(g.b.text())); takePhoto(g.b, snap(h)); await until(() => gd.getElementById('name'), 8000, '사진으로 초대 읽기');
  } else {
    h.click('near-send'); await until(() => sent.length && /복사했어요/.test(h.text())); assert.match(sent[0].text!, /^PartyGameFriends#n/); g = openFile(game, share, apple ? iphone(game) : ANDROID); gd = g.b.dom.window.document; await until(() => gd.querySelector('[data-what=mode]'));
    choose(g.b, 'mode', 'friends'); choose(g.b, 'friends', 'near'); choose(g.b, 'near', 'join'); await until(() => !gd.getElementById('shoot')!.hidden); submit(g.b, 'near-text', `같은 와이파이에서 게임하자! ${sent[0].text}`); await until(() => gd.getElementById('name'), 5000);
  }
  if (apple) { assert.equal(g.b.dom.window.location.protocol, 'data:'); assert.throws(() => g.b.dom.window.localStorage); }
  submit(g.b, 'name', '지훈'); await until(() => gd.querySelector('svg.qr'), 6000, '친구의 답'); if (share !== 'photo') { g.b.click('near-reply'); await until(() => g.sent.length); }
  await new Promise(r => setTimeout(r, 4000)); // 메신저로 오가는 틈
  if (share === 'photo') { takePhoto(h, snap(h)); await until(() => /그건 방장의 QR/.test(h.text())); takePhoto(h, snap(g.b)); } else submit(h, 'near-text', g.sent[0].text!); await until(() => gd.getElementById('felt'), 8000, '친구 입장'); h.click('near-close');
  const hand = (b: Browser) => +(b.text().match(/([\d,]+)번째 판/)?.[1] ?? 0); await until(() => { playOne(h, Math.random); playOne(g.b, Math.random); return hand(h) >= 2 && hand(g.b) === hand(h) && [...hd.querySelectorAll('.pod .name span')].some(x => x.textContent === '지훈'); }, 60000, '함께 2번째 판');
  assert.deepEqual([...h.errors, ...g.b.errors], []);
});
