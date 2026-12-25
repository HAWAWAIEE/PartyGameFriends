// 완성된 게임 파일을 웹 페이지로 열었을 때: 친구가 링크 하나로, 방장은 아무것도 안 누르고 함께 한다.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import wrtc from '@roamhq/wrtc';
import jsQR from 'jsqr';
import { choose, open, playOne, submit, until, type Browser } from './browser.ts';
import { mailman } from './mailman.ts';

let html = '', js = ''; const all: Browser[] = [], lines: RTCPeerConnection[] = [], shared: ShareData[] = [], WEB = 'https://hawawaiee.github.io/PartyGameFriends/', FILE = 'file:///storage/emulated/0/Download/PartyGameFriends.html';
before(() => { const out = process.env.PAGE_FILE ? '' : mkdtempSync(join(tmpdir(), 'pf-')); if (out) execSync(`node scripts/build.ts ${out}`); const whole = readFileSync(process.env.PAGE_FILE ?? `${out}/PartyGameFriends.html`, 'utf8'), at = whole.lastIndexOf('<script>'), end = whole.indexOf('</script>', at); js = whole.slice(at + 8, end); html = whole.slice(0, at) + whole.slice(end + 9); });
after(() => { for (const b of all) b.close(); for (const l of lines) l.close(); setTimeout(() => process.exit(), 300).unref(); });
const doc = (b: Browser) => b.dom.window.document, pods = (b: Browser) => [...doc(b).querySelectorAll('.pod .name span')].map(x => x.textContent), round = (b: Browser) => +(b.text().match(/([\d,]+)번째 판/)?.[1] ?? 0);
function visit(url: string, mail: ReturnType<typeof mailman>, kept?: Record<string, string>) {
  const b = open(html, js, url, kept, { WebSocket: mail.Socket, RTCPeerConnection: function (o: RTCConfiguration) { const pc = new wrtc.RTCPeerConnection(o) as RTCPeerConnection; lines.push(pc); return pc; } }); Object.defineProperty(b.dom.window.navigator, 'share', { value: async (d: ShareData) => { shared.push(d); } }); all.push(b); return b;
}
function look(b: Browser): [string, number] { const s = doc(b).querySelector('svg.qr')!, n = +s.getAttribute('viewBox')!.split(' ')[2], k = 5, p = new Uint8ClampedArray(n * k * n * k * 4).fill(255); for (const [, x, y, w] of s.querySelector('path')!.getAttribute('d')!.matchAll(/M(\d+) (\d+)h(\d+)/g)) for (let i = +y * k; i < (+y + 1) * k; i++) for (let j = +x * k; j < (+x + +w) * k; j++) p.fill(0, (i * n * k + j) * 4, (i * n * k + j) * 4 + 3); return [jsQR(p, n * k, n * k)!.data, n]; }
async function make(h: Browser) { await until(() => doc(h).querySelector('[data-what=mode]')); choose(h, 'mode', 'friends'); choose(h, 'friends', 'near'); choose(h, 'near', 'make'); choose(h, 'game', 'onecard'); choose(h, 'size', '3'); while (h.has('onward')) h.click('onward'); if (doc(h).getElementById('name')) submit(h, 'name', '방장'); h.click('near-make'); }

for (const from of [WEB, FILE]) test(`${from === WEB ? '웹 페이지' : '받은 파일'}로 연 방장: 링크 하나로 둘이 들어와 함께 하고, 새로고침해도 돌아온다`, async () => {
  const mail = mailman(), h = visit(from, mail); shared.length = 0; await make(h); await until(() => doc(h).querySelector('#door svg'), 5000, '방장 QR'); assert.ok(!doc(h).getElementById('cam'), '방장은 찍을 것이 없다');
  const [url, n] = look(h); assert.match(url, /^https:\/\/hawawaiee\.github\.io\/PartyGameFriends\/#j[\w-]{27}$/); assert.ok(n <= 41, `QR 한 변 ${n}칸`); h.click('door-send'); await until(() => shared.length === 1); assert.ok((shared[0].url ?? shared[0].text)!.endsWith(url)); await until(() => /바로 들어와요/.test(doc(h).getElementById('near-say')!.textContent!));
  const g: Browser[] = []; for (const name of ['지훈', '서연']) { const b = visit(url, mail); await until(() => doc(b).getElementById('name'), 3000, '이름'); submit(b, 'name', name); await until(() => doc(b).querySelector('.game'), 10000, name + ' 입장'); g.push(b); }
  assert.equal(look(h)[0], url, 'QR은 그대로'); assert.ok(h.has('near-hand')); h.click('near-close'); const five = [h, ...g]; await until(() => { for (const x of five) playOne(x, Math.random); return pods(h).includes('지훈') && pods(h).includes('서연') && round(h) >= 2 && five.every(x => round(x) === round(h)); }, 60000, '함께 두 번째 판');
  // 친구가 새로고침하면 이름도 안 묻고 돌아온다
  const kept = Object.fromEntries(Object.entries({ ...g[0].dom.window.localStorage })) as Record<string, string>, at = g[0].dom.window.location.href; assert.equal(at, url); g[0].close(); const back = visit(at, mail, kept); await until(() => doc(back).querySelector('.game'), 15000, '돌아옴'); assert.equal(pods(h).filter(x => x === '지훈').length, 1);
  for (const x of [h, g[1], back]) assert.deepEqual(x.errors, []);
});
test('중계소가 안 되면 서로 찍는 방법이 나오고, 바로 들어오기가 안 될 때도 고를 수 있다', async () => {
  const bad = mailman(); bad.down = true; const h = visit(WEB, bad); await make(h); await until(() => doc(h).querySelector('#qr svg'), 8000, '손으로 잇는 QR'); assert.ok(look(h)[0].startsWith(WEB + '#n')); bad.down = false; await until(() => doc(h).querySelector('#door svg'), 20000, '살아나면 링크로');
  h.click('near-hand'); await until(() => doc(h).querySelector('#qr svg'), 3000, '골라서 손으로'); assert.ok(doc(h).getElementById('near-text')); assert.deepEqual(h.errors, []);
});
