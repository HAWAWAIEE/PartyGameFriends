import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { execSync } from 'node:child_process';
import { handful, split } from '../src/games/card/poker/screen/chips.ts';
import { wave } from '../src/core/screen/index.ts';
import { chips, open, playOne, SOUNDS, sleep, until, type Browser, choose, setUp, submit } from './browser.ts';
import { seeded } from './oracle.ts';

let html = '', js = '';
before(() => {
  const out = mkdtempSync(join(tmpdir(), 'pf-')); execSync(`node scripts/build.ts ${out}`); html = readFileSync(`${out}/site/index.html`, 'utf8');
  js = readFileSync(`${out}/site/main.js`, 'utf8').replaceAll(/setTimeout\(/g, 'fastTimeout(');
  js = `const from=Date.now(),clock=Date.now.bind(Date);Date.now=()=>from+(clock()-from)*60;const fastTimeout=(f,ms,...a)=>window.setTimeout(f,ms/60,...a);${js}`; // 60배로 흐르는 시계
});
const start = async (b: Browser, game: string) => {
  await until(() => b.dom.window.document.querySelector('[data-what=mode]')); setUp(b, game === 'draw' ? { game, blinds: '25/50', buyIn: 3000, size: 8 } : { game });
  assert.ok(!b.text().includes('${')); assert.match(b.text(), game === 'draw' ? /포커.*드로우.*나와 AI 7명.*25\/50.*3,000/ : /포커.*홀덤.*나와 AI 5명.*5\/10.*1,000/);
  b.click('solo'); await until(() => b.dom.window.document.getElementById('felt'), 5000, '테이블');
};

for (const game of ['holdem', 'draw']) test(`${game}: 화면 버튼만으로 12판을 치고 결과를 본다`, async () => {
  const b = open(html, js, 'http://solo.test/'), r = seeded(game === 'draw' ? 5 : 6), did = new Set<string>(); await start(b, game);
  const doc = b.dom.window.document; let guard = 0, most = 0, landed = 0; const help = new Set<string>();
  while (!/1[2-9]번째 판/.test(b.text())) { if (guard++ > 3000) throw new Error('멈춤: ' + b.text().slice(0, 500)); const x = playOne(b, r); if (x) did.add(x); await sleep(12);
    most = Math.max(most, chips(b).flying);
    if (b.has('call')) assert.ok(!doc.querySelector('.settle') && !doc.querySelector('.dying'), '탈락의 움직임은 그 판이 끝날 때 한 번만');
    if (b.has('call') && landed % 3 === 0) { // 도움말을 열어도 판은 그대로다
      b.click('help'); const box = doc.querySelector('.help')!, words = box.textContent!; assert.equal(box.querySelectorAll('.kinds li').length, 10); assert.match(words, /내 차례예요/); assert.ok(!/NaN|undefined|null/.test(words), words);
      assert.ok(!/%/.test(words), '설명에는 내 패의 확률이 없다'); b.click('close'); assert.ok(!doc.querySelector('.help'));
      b.click('odds'); const near = doc.querySelector('.odds')!; assert.match(near.textContent!, /지금은 /); assert.ok(b.has('call'), '창을 켜도 칠 수 있다'); help.add(near.querySelector('.near') ? '확률' : '안내'); assert.ok(!/NaN|undefined|null/.test(near.textContent!));
      b.click('odds'); assert.ok(!doc.querySelector('.odds')); if (landed % 2) b.click('odds'); else b.click('menu'), b.click('close'); }
    if (landed % 3 === 1 && doc.querySelector('.odds')) b.click('odds');
    // 내 차례에는 다른 일이 없으니, 칩이 다 내려앉으면 보이는 칩의 합이 바이인의 배수여야 한다
    if (b.has('call')) { await until(() => { const c = chips(b); return !c.flying && c.pot > 0 && c.banks.length === doc.querySelectorAll('.pod').length + 1 && (c.banks.reduce((p, q) => p + q, 0) + c.pot) % 1000 === 0; }, 1500, '칩이 내려앉기 ' + JSON.stringify(chips(b))); landed++; } }
  assert.ok(help.has('확률'), '가까운 족보'); assert.match(b.text(), game === 'draw' ? /25\/50/ : /5\/10/);
  if (game === 'draw') { b.click('menu'); b.click('blinds', '50/100'); await until(() => doc.querySelector('.sheet [data-do=blinds][aria-pressed=true]')?.textContent === '50/100', 2000, '판돈 누름'); b.click('close'); await until(() => { playOne(b, r); return /50\/100/.test(b.text()); }, 8000, '판돈 변경'); }
  assert.ok(most >= 5, `한꺼번에 날아간 칩 ${most}`); assert.ok(landed > 10, `멈춘 화면 ${landed}`);
  assert.deepEqual(b.errors, []); assert.ok(did.has('call') && did.has('next')); if (game === 'draw') assert.ok(did.has('discard'));
  const rivals = game === 'draw' ? 7 : 5; assert.equal(doc.querySelectorAll('.pod').length, rivals); assert.equal(doc.querySelectorAll('.pod em').length, rivals); assert.ok(!doc.querySelector('.me b b'), '이름은 글자로만');
  assert.ok(!/NaN|undefined|null|\[object/.test(b.text()), b.text());
  for (const s of ['raise', 'call', 'fold', 'check', 'chip']) assert.ok(b.played.includes(`poker.${s}`), `소리 ${s}`);
  assert.ok(b.played.filter(s => s === 'poker.chip').length > b.played.filter(s => s === 'poker.call').length);
  b.click('menu'); b.click('sound', 'off'); b.click('close'); const heard = b.played.length; for (let i = 0; i < 20; i++) { playOne(b, r); await sleep(12); } assert.equal(b.played.length, heard, '끄면 조용하다');
  b.click('menu'); b.click('end'); b.click('end'); await until(() => { playOne(b, r); return /오늘의 결과/.test(b.text()); }, 15000, '결과');
  assert.match(b.text(), /AI (하수|중수|고수)/); b.click('restart'); await until(() => /1번째 판/.test(b.text())); assert.deepEqual(b.errors, []); b.close();
});
test('소리는 서로 다르고, 찢어지지 않는다', () => {
  const all = SOUNDS.map(k => wave(k, 44100)); assert.equal(new Set(all.map(w => w.length)).size, SOUNDS.length);
  for (const w of all) { assert.ok(w.every(x => Math.abs(x) <= .81)); assert.ok(Math.abs(w[0]) < .01 && Math.abs(w.at(-1)!) < .01, '딱 소리 없이 시작하고 끝난다'); }
  // 체크는 짧고 밝게, 폴드는 길고 낮게. 둘이 비슷해지면 안 된다
  const about = (w: Float32Array) => { let sum = 0, turns = 0, k = 0; const all = w.reduce((a, x) => a + x * x, 0); while (sum < all * .95) { sum += w[k] ** 2; if (k && (w[k] > 0) !== (w[k - 1] > 0)) turns++; k++; } return { ms: k / 44.1, hz: turns / 2 / (k / 44100) }; };
  const check = about(wave('poker.check', 44100)), fold = about(wave('poker.fold', 44100)); assert.ok(check.ms < 30 && fold.ms > 120 && check.hz > fold.hz * 4, JSON.stringify({ check, fold }));
});
test('칩으로 나눈 금액의 합은 그대로다', () => {
  for (let n = 0; n <= 60000; n += n < 300 ? 1 : 97) {
    for (const rich of [true, false]) assert.equal(split(n, rich).reduce((a, b) => a + b, 0), n);
    for (const [lo, hi] of [[1, 14], [12, 30]]) { const h = handful(n, lo, hi); assert.equal(h.reduce((a, c) => a + c.worth, 0), n); assert.ok(h.length <= hi && h.length >= Math.min(lo, n), `${n}: ${h.length}`); }
  }
});
test('새로고침해도 치던 판을 이어 친다', async () => {
  const b = open(html, js, 'http://solo.test/'); await start(b, 'holdem'); await until(() => b.has('call') || b.has('next'));
  const stored = Object.fromEntries(Object.entries({ ...b.dom.window.localStorage })), cards = [...b.dom.window.document.querySelectorAll('.me .card')].map(c => c.getAttribute('aria-label')); b.close();
  const c = open(html, js, 'http://solo.test/', stored); await until(() => c.has('resume')); c.click('resume'); await until(() => c.dom.window.document.querySelector('.me .card'));
  assert.deepEqual([...c.dom.window.document.querySelectorAll('.me .card')].map(x => x.getAttribute('aria-label')), cards); c.close();
});

test('첫 화면은 하나씩 묻고, 뒤로 가거나 한 줄만 고칠 수 있다', async () => {
  const b = open(html, js, 'http://solo.test/'), d = b.dom.window.document, title = () => d.querySelector('h2')?.textContent ?? '';
  await until(() => d.querySelector('[data-what=mode]')); assert.equal(d.querySelectorAll('button:not(.about)').length, 2, '처음에는 혼자와 친구 둘 중 하나만'); assert.ok(!b.has('resume'));
  choose(b, 'mode', 'solo'); assert.equal(title(), '무슨 게임을 할까요?'); assert.match(b.text(), /Card Games.*포커.*원카드.*도둑잡기/); assert.ok(!b.has('same'), '처음 온 사람에게는 지난 설정이 없다');
  choose(b, 'game', 'poker'); assert.equal(title(), '어떤 포커를 칠까요?'); choose(b, 'variant', 'draw'); choose(b, 'size', '4'); assert.match(title(), /블라인드/); b.click('previous'); assert.match(title(), /몇 명/); assert.equal(d.querySelector('[aria-pressed=true]')!.textContent, '4명');
  choose(b, 'size', '3'); choose(b, 'blinds', '50/100'); assert.match(b.text(), /5005BB/); choose(b, 'buyin', '10000'); choose(b, 'levels', 'low'); choose(b, 'levels', 'mid'); choose(b, 'levels', 'high'); assert.equal(d.querySelectorAll('[aria-pressed=true]').length, 1, '마지막 하나는 못 끈다'); b.click('onward');
  assert.match(b.text(), /나와 AI 2명/); choose(b, 'edit', 'ask:blinds'); assert.ok(!d.querySelector('.steps')); choose(b, 'blinds', '10/20'); assert.match(title(), /이대로 시작/); assert.match(b.text(), /10\/20/); assert.match(b.text(), /AI 실력고수/);
  b.click('solo'); await until(() => d.getElementById('felt')); assert.equal(d.querySelectorAll('.pod').length, 2); b.click('menu'); b.click('home');
  assert.ok(b.has('resume')); choose(b, 'mode', 'solo'); b.click('same'); assert.match(b.text(), /드로우.*나와 AI 2명.*10\/20.*10,000/); assert.deepEqual(b.errors, []); b.close();
});
test('방 서버가 없는 페이지에서는 주소나 초대 링크로 이어 준다', async () => {
  const b = open(html, js, 'http://solo.test/'), d = b.dom.window.document, href = () => d.querySelector<HTMLAnchorElement>('a.go')?.href; await until(() => d.querySelector('[data-what=mode]'));
  choose(b, 'mode', 'friends'); assert.match(b.text(), /멀티플레이.*멀리 있는 친구들과 플레이.*가까이 있는 친구들과 플레이/); choose(b, 'friends', 'near'); const shut = () => [...d.querySelectorAll<HTMLButtonElement>('.tile')].map(x => x.querySelector('b')!.textContent + (x.disabled ? ' 잠김' : '')); assert.deepEqual(shut(), ['방 만들기 잠김', '방에 입장하기 잠김']); b.click('previous'); choose(b, 'friends', 'far'); assert.deepEqual(shut(), ['방 만들기 잠김', '방에 입장하기']); choose(b, 'far', 'join'); const link = `https://pf.example.workers.dev/r/${'a1'.repeat(16)}#abc123.${'0f'.repeat(16)}`;
  for (const x of ['', '안녕', 'javascript:alert(1)', link.replace('https', 'http')]) { submit(b, 'address', x); assert.ok(d.querySelector('[role=alert]'), x); assert.equal(href(), undefined); }
  submit(b, 'address', `지훈아 여기로 와 ${link}`); assert.equal(href(), link); assert.ok(!b.text().includes('0f0f'), '비밀값은 화면에 쓰지 않는다');
  b.click('previous'); submit(b, 'address', 'pf.example.workers.dev/x?y=1'); assert.equal(href(), 'https://pf.example.workers.dev/');
  assert.deepEqual(b.errors, []); b.close();
});
