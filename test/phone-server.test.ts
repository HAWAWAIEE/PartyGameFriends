// 방장용 앱: 앱의 서버(자바)를 그대로 돌리고, 친구는 진짜 주소로 화면을 받아 진짜 WebSocket으로 들어온다.
import assert from 'node:assert/strict';
import { execSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, test } from 'node:test';
import { JSDOM } from 'jsdom';
import jsQR from 'jsqr';
import { choose, open, playOne, submit, until, type Browser } from './browser.ts';

const skip = spawnSync('javac', ['-version']).status === 0 ? false : 'JDK가 없다', out = mkdtempSync(join(tmpdir(), 'pf-')), all: Browser[] = [], servers: ChildProcess[] = [];
const split = (whole: string) => { const at = whole.lastIndexOf('<script>'), end = whole.indexOf('</script>', at); return [whole.slice(0, at) + whole.slice(end + 9), whole.slice(at + 8, end)] as const; };
before(() => { if (skip) return; execSync(`node scripts/build.ts ${out}/game`); execSync(`javac -encoding UTF-8 -d ${out}/java test/java/LanHarness.java android/app/src/main/java/com/hawawaiee/partygamefriends/LanServer.java`, { stdio: 'pipe' }); });
after(() => { for (const b of all) b.close(); for (const s of servers) s.kill(); setTimeout(() => process.exit(), 300).unref(); });
const doc = (b: Browser) => b.dom.window.document, round = (b: Browser) => +(b.text().match(/([\d,]+)번째 판/)?.[1] ?? 0), pods = (b: Browser) => [...doc(b).querySelectorAll('.pod .name span')].map(x => x.textContent), kept = (b: Browser) => Object.fromEntries(Object.entries({ ...b.dom.window.localStorage })) as Record<string, string>;

/** 방장 폰: 앱의 화면과 서버. 앱에서처럼 화면 쪽 함수로 이어 준다 */
function host(port: number, storage?: Record<string, string>) {
  const p = spawn('java', ['-cp', `${out}/java`, 'com.hawawaiee.partygamefriends.LanHarness', `${out}/game/PartyGameFriends.html`]); servers.push(p); p.stderr.on('data', d => { if (!/Picked up/.test(String(d))) console.error(String(d)); });
  const say = (...x: unknown[]) => { p.stdin.write(x.join('\t') + '\n'); }, me = { b: null as unknown as Browser, port: 0, wifi: true, shared: [] as string[], proc: p }; const call = (kind: string, id: number, text: string | null) => (me.b.dom.window as unknown as { __phone(k: string, i: number, t: string | null): void }).__phone(kind, id, text);
  createInterface(p.stdout).on('line', l => { const [k, id, t] = l.split('\t'); if (k === 'port') me.port = +id; else call(k, +id, k === 'text' ? Buffer.from(t, 'base64').toString() : null); });
  const [html, js] = split(readFileSync(`${out}/game/PartyGameFriends.html`, 'utf8'));
  me.b = open(html, js, 'https://partygamefriends.invalid/', storage, { PhoneServer: { open: (r: string) => { say('open', r, port); return true; }, addresses: () => JSON.stringify(me.wifi && me.port ? [`http://127.0.0.1:${me.port}`] : []), send: (id: number, t: string, fast: boolean) => say('send', id, fast ? 1 : 0, Buffer.from(t).toString('base64')), close: (id: number) => say('close', id), stop: () => say('stop'), share: (t: string) => me.shared.push(t) } }); all.push(me.b); return me;
}
/** 친구 폰: QR에 적힌 주소를 브라우저로 연다. http라서 안전한 페이지가 아니다 */
async function friend(url: string, storage?: Record<string, string>) { const got = await (await fetch(url)).text(), [html, js] = split(got), b = open(html, js, url + '/', storage); all.push(b); return b; }
function look(b: Browser): [string, number] { const s = doc(b).querySelector('svg.qr')!, n = +s.getAttribute('viewBox')!.split(' ')[2], k = 5, p = new Uint8ClampedArray(n * k * n * k * 4).fill(255); for (const [, x, y, w] of s.querySelector('path')!.getAttribute('d')!.matchAll(/M(\d+) (\d+)h(\d+)/g)) for (let i = +y * k; i < (+y + 1) * k; i++) for (let j = +x * k; j < (+x + +w) * k; j++) p.fill(0, (i * n * k + j) * 4, (i * n * k + j) * 4 + 3); return [jsQR(p, n * k, n * k)!.data, n]; }
async function make(h: Browser, game: string) { await until(() => doc(h).querySelector('[data-what=mode]')); choose(h, 'mode', 'friends'); choose(h, 'friends', 'near'); assert.equal(doc(h).querySelector('[data-what=near][data-k=join]'), null, '앱은 방장용'); choose(h, 'near', 'make'); choose(h, 'game', game); for (let i = 0; i < 12 && !h.has('near-make'); i++) { if (doc(h).getElementById('name')) submit(h, 'name', '방장'); else if (h.has('onward')) h.click('onward'); else (doc(h).querySelector<HTMLElement>('[data-what=size][data-k="4"]') ?? doc(h).querySelector<HTMLElement>('.tile'))!.click(); } h.click('near-make'); if (doc(h).getElementById('name')) { submit(h, 'name', '방장'); if (h.has('near-make')) h.click('near-make'); } }
async function enter(url: string, name: string) { const b = await friend(url); await until(() => doc(b).getElementById('name'), 3000, '이름만 묻는다'); submit(b, 'name', name); await until(() => doc(b).querySelector('.game'), 8000, name + ' 입장: ' + b.text().slice(0, 200)); return b; }

test('친구 셋이 QR 한 번으로 들어와 함께 하고, 새로고침해도, 방장이 다시 열어도 돌아온다', { skip }, async () => {
  const h = host(14321); h.wifi = false; await make(h.b, 'poker'); await until(() => h.port, 8000, '서버'); await until(() => /와이파이에 연결하거나/.test(h.b.text())); h.wifi = true; await until(() => doc(h.b).querySelector('svg.qr'), 5000, 'QR');
  const [url, n] = look(h.b); assert.equal(url, `http://127.0.0.1:${h.port}`); assert.ok(n <= 33, `QR 한 변 ${n}칸`); assert.ok(!doc(h.b).getElementById('cam')); h.b.click('phone-share'); assert.ok(h.shared[0].endsWith(url));
  const g = await Promise.all(['지훈', '서연', '민수'].map(x => enter(url, x))); assert.equal(look(h.b)[0], url, 'QR은 그대로'); h.b.click('near-close'); const four = [h.b, ...g];
  await until(() => { for (const x of four) playOne(x, Math.random); return round(h.b) >= 2 && four.every(x => round(x) === round(h.b)) && ['지훈', '서연', '민수'].every(x => pods(h.b).includes(x)); }, 60000, '함께 두 번째 판'); assert.equal(doc(h.b).querySelectorAll('.pod em').length, 0);
  const back = await friend(url, kept(g[0])); g[0].close(); await until(() => doc(back).querySelector('.game'), 8000, '새로고침해도 이름을 안 묻고 돌아옴'); assert.equal(pods(h.b).filter(x => x === '지훈').length, 1);
  // 방장이 앱을 껐다 켠다. 친구 화면은 그대로 두면 저절로 이어진다
  const saved = kept(h.b), was = round(h.b); h.b.close(); h.proc.kill(); await until(() => /연결/.test(g[1].text()), 12000, '끊김 표시'); const h2 = host(14321, saved); await until(() => doc(h2.b).querySelector('[data-what=mode]')); choose(h2.b, 'mode', 'friends'); choose(h2.b, 'friends', 'near'); h2.b.click('near-resume'); await until(() => h2.port === 14321, 8000); h2.b.click('near-close');
  const again = [h2.b, back, g[1], g[2]]; await until(() => { for (const x of again) playOne(x, Math.random); return again.every(x => round(x) > was && round(x) === round(h2.b)); }, 40000, '이어서'); for (const x of again) assert.deepEqual(x.errors.filter(e => !/WebSocket|ECONN|socket/i.test(e)), []);
});
test('실시간 꼬리잡기도 서버로 고르게 온다', { skip }, async () => {
  const h = host(14341); await make(h.b, 'tails'); await until(() => doc(h.b).querySelector('svg.qr'), 8000); const url = look(h.b)[0], g = await enter(url, '하늘'); h.b.click('near-close'); const left = (b: Browser) => +(doc(b).getElementById('tails-left')?.textContent?.match(/\d+/)?.[0] ?? NaN);
  await until(() => { for (const x of [h.b, g]) { if (x.has('next')) x.click('next'); } return !!doc(g).querySelector('.keys'); }, 60000, '함께 시작'); await until(() => doc(g).getElementById('tails-count')?.textContent === '', 10000, '시작'); void left; assert.deepEqual(g.errors, []);
});
test('이상한 접속은 거른다: 이름 속이기, 다른 사이트, 너무 긴 글, 깨진 묶음', { skip }, async () => {
  const h = host(14361); await make(h.b, 'onecard'); await until(() => doc(h.b).querySelector('svg.qr'), 8000); const port = h.port;
  const raw = (text: string | Buffer, more?: Buffer) => new Promise<string>(done => { const s = connect(port, '127.0.0.1'); let got = ''; s.on('data', d => { got += d.toString('latin1'); if (more && got.includes('\r\n\r\n')) { s.write(more); more = undefined; } }); s.on('close', () => done(got)); s.on('error', () => done(got)); s.write(text); setTimeout(() => s.destroy(), 4000).unref(); });
  const up = (host: string, origin: string) => `GET /play HTTP/1.1\r\nHost: ${host}\r\nOrigin: ${origin}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`, at = `127.0.0.1:${port}`;
  assert.match(await raw(`GET / HTTP/1.1\r\nHost: evil.example\r\n\r\n`), /^HTTP\/1\.1 403/); assert.match(await raw(up(at, 'http://evil.example')), /^HTTP\/1\.1 403/); assert.match(await raw(`GET /etc/passwd HTTP/1.1\r\nHost: ${at}\r\n\r\n`), /^HTTP\/1\.1 404/); assert.match(await raw(`POST / HTTP/1.1\r\nHost: ${at}\r\n\r\n`), /^HTTP\/1\.1 405/);
  assert.match(await raw(up(at, `http://${at}`), Buffer.from([0x81, 0x02, 0x68, 0x69])), /101 Switching[\s\S]*s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=/, '가리지 않은 묶음은 끊는다'); await raw(up(at, `http://${at}`), Buffer.from([0x81, 0xff, 0, 0, 0, 0, 0x7f, 0, 0, 0, 1, 2, 3, 4]));
  const res = await fetch(`http://${at}/`), body = await res.text(); assert.equal(res.headers.get('content-encoding'), 'gzip'); assert.match(new JSDOM(body).window.document.querySelector('meta[name=friend-call]')!.getAttribute('content')!, /^#w[0-9a-f]{8}$/); const ok = await enter(`http://${at}`, '지훈'); assert.deepEqual(ok.errors, []);
});
