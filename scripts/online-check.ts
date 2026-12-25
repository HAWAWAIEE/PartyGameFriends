// 친구 방을 실제로 돌려 본다: 내 PC에서 Cloudflare 실행 환경(wrangler dev)을 켜고, 브라우저 넷이 서로 붙어 친다. 1~2분 걸린다.
//   npm run build && node scripts/online-check.ts
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { choose, open, playOne, setUp, sleep, submit, until, type Browser } from '../test/browser.ts';

const PORT = 8790, ORIGIN = `http://localhost:${PORT}`, state = mkdtempSync(join(tmpdir(), 'pf-')), html = readFileSync('dist/site/index.html', 'utf8'), js = readFileSync('dist/site/main.js', 'utf8');
let server: ChildProcess;
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}초  ${s}`), t0 = Date.now();
async function up(...env: string[]) {
  server = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', String(PORT), '--persist-to', state, ...env.flatMap(e => ['--var', e])], { stdio: process.env.SHOW ? 'inherit' : 'ignore', detached: process.platform !== 'win32' });
  await until(async () => true); for (let i = 0; i < 60; i++) { try { if ((await fetch(ORIGIN + '/api/info')).ok) return; } catch { /* 아직 */ } await sleep(500); } throw new Error('서버가 안 켜짐');
}
const down = () => new Promise<void>(done => { server.once('exit', () => done()); if (process.platform === 'win32') server.kill(); else process.kill(-server.pid!, 'SIGTERM'); });
const visit = (path: string, storage?: Record<string, string>) => open(html, js, ORIGIN + path, storage);
const storage = (b: Browser) => Object.fromEntries(Object.entries({ ...b.dom.window.localStorage })) as Record<string, string>;
const doc = (b: Browser) => b.dom.window.document, handNo = (b: Browser) => +(b.text().match(/([\d,]+)번째 판/)?.[1].replace(',', '') ?? 0);
const names = (b: Browser) => [...doc(b).querySelectorAll('.pod .name span')].map(x => x.textContent);
async function playTo(all: Browser[], n: number) { await until(() => { for (const b of all) playOne(b, Math.random); return handNo(all[0]) >= n; }, 120000, `${n}번째 판까지: ${all[0].text().slice(0, 300)}`); }
async function invite(h: Browser, name: string): Promise<string> {
  if (!doc(h).querySelector('.sheet')) h.click('menu');
  const input = doc(h).getElementById('guest') as HTMLInputElement; input.value = name;
  input.form!.dispatchEvent(new h.dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => [...doc(h).querySelectorAll('.guest')].some(g => g.textContent!.includes(name) && g.querySelector('.link')), 5000, '초대 링크');
  return [...doc(h).querySelectorAll('.guest')].find(g => g.textContent!.includes(name))!.querySelector('.link')!.textContent!.replace(ORIGIN, '');
}
const create = (body: object, origin = ORIGIN) => fetch(ORIGIN + '/api/rooms', { method: 'POST', headers: { origin }, body: JSON.stringify({ name: '방장', game: 'poker', settings: { variant: 'holdem', small: 5, big: 10, buyIn: 1000 }, size: 6, levels: ['low'], ...body }) }).then(x => x.status);
try {
  await up(); assert.deepEqual(await (await fetch(ORIGIN + '/api/info')).json(), { rooms: 'closed' }); assert.equal(await create({}), 503); await down(); log('방장 암호가 없으면 방 만들기가 닫힘');
  const key = 'for-this-check-only-' + Math.random(); await up(`ROOM_KEY:${key}`); assert.deepEqual(await (await fetch(ORIGIN + '/api/info')).json(), { rooms: 'key' });
  assert.deepEqual([await create({}), await create({ key: 'wrong' }), await create({ key }, 'https://example.com'), await create({ key, name: 'x'.repeat(5000) }), await create({ key })], [403, 403, 403, 413, 200]);
  assert.equal((await fetch(`${ORIGIN}/ws/${'0'.repeat(32)}`)).status, 426); const top = await fetch(`${ORIGIN}/r/${'0'.repeat(32)}`); assert.match(top.headers.get('content-security-policy') ?? '', /script-src 'self'/); await down(); log('틀린 암호, 다른 사이트, 너무 큰 요청을 막음');
  await up('LOCAL_OPEN:yes'); log('방 서버 켜짐');
  let h = visit('/'); await sleep(500); setUp(h, { name: '방장' }); assert.match(h.text(), /이대로 방을 만들까요.*모두 6명.*방장/); h.click('create');
  await until(() => doc(h).querySelector('.sheet'), 8000, '메뉴'); const path = h.dom.window.location.pathname; assert.equal(h.dom.window.location.hash, '', '주소창에 방장의 비밀값이 남음'); assert.ok(h.has('copy-mine'));
  const linkA = await invite(h, '지훈'), linkB = await invite(h, '서연'); h.click('close'); assert.notEqual(linkA, linkB); log('방장이 친구 둘의 링크를 따로 만듦');
  let a = visit(linkA); await until(() => a.has('accept')); await sleep(300); assert.ok(!names(h).includes('지훈')); a.click('accept');
  const b = visit('/'); await sleep(500); choose(b, 'mode', 'friends'); choose(b, 'friends', 'far'); choose(b, 'far', 'join'); submit(b, 'invite', ORIGIN + linkB); await until(() => b.has('accept'), 5000, '참가하기로 연 초대'); b.click('accept');
  await until(() => a.has('menu') && b.has('menu'), 8000, '입장');
  await until(() => { for (const x of [h, a, b]) playOne(x, Math.random); return names(h).includes('지훈') && names(h).includes('서연'); }, 60000, '착석'); log('두 친구가 AI를 밀어내고 앉음: ' + names(h).join(', '));
  assert.equal(doc(h).querySelectorAll('.pod em').length, 3); let n = handNo(h); await playTo([h, a, b], n + 2); log(`셋이 AI 3명과 ${handNo(h)}번째 판까지 침`);
  assert.equal(handNo(a), handNo(h));

  const phone = visit(linkA); await until(() => phone.has('accept')); phone.click('accept'); await until(() => /방장을 기다려요/.test(phone.text()), 5000, '새 기기 대기');
  h.click('menu'); await until(() => h.has('allow'), 5000, '허용 버튼'); h.click('deny'); await until(() => /허용하지 않았어요/.test(phone.text()), 5000, '거절'); h.click('close'); log('전달된 링크는 방장이 거절하자 못 들어옴');

  const kept = storage(a); a.close(); await until(() => /연결 끊김/.test(h.text()), 8000, '끊김 표시'); a = visit(linkA, kept); await until(() => /번째 판/.test(a.text()), 8000, '재접속'); assert.ok(!a.has('accept')); log('끊긴 친구가 같은 기기로 자리에 돌아옴');

  h.click('menu'); h.click('variant', 'draw'); h.click('close'); n = handNo(h); const before = handNo(h);
  await playTo([h, a, b], n + 1); await until(() => { for (const x of [h, a, b]) playOne(x, Math.random); return h.dom.window.document.querySelector('#top strong')?.textContent === '드로우'; }, 60000, '종목 변경'); log('판 사이에 드로우로 바뀜');
  await down(); log('방 서버를 껐다 켬'); await until(() => /다시 연결하는 중/.test(h.text()), 8000, '끊김 안내'); await up('LOCAL_OPEN:yes');
  await until(() => [h, a, b].every(x => !/다시 연결하는 중/.test(x.text())), 20000, '모두 재접속'); assert.ok(handNo(h) >= before); n = handNo(h); await playTo([h, a, b], n + 2); log(`이어서 ${handNo(h)}번째 판까지 침`);

  h.click('menu'); const seoyeon = [...doc(h).querySelectorAll('.guest')].find(g => g.textContent!.includes('서연'))!; const id = seoyeon.querySelector<HTMLElement>('[data-do=revoke]')!.dataset.k!;
  h.click('revoke', id); h.click('revoke', id); await until(() => /방장이 이 링크를 취소했어요/.test(b.text()), 5000, '취소'); assert.ok(!a.has('copy-mine')); h.click('close'); log('취소한 친구는 바로 끊김');
  h.click('menu'); h.click('end'); h.click('end'); await until(() => { for (const x of [h, a]) playOne(x, Math.random); return /오늘의 결과/.test(h.text()) && /오늘의 결과/.test(a.text()); }, 60000, '결과'); assert.match(a.text(), /AI (하수|중수|고수)/); log('둘 다 결과 화면과 AI의 정체를 봄');
  const kept2 = storage(h); h.close(); h = visit(path, kept2); await until(() => /오늘의 결과/.test(h.text()), 8000, '방장 재접속');
  for (const x of [h, a, b, phone]) { assert.deepEqual(x.errors.filter(e => !/WebSocket|ECONN|socket/i.test(e)), []); x.close(); }
  log('모두 통과');
} finally { await down().catch(() => {}); rmSync(state, { recursive: true, force: true }); }
process.exit(0);
