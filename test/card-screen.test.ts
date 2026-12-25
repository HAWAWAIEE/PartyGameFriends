// 원카드와 도둑잡기를 화면 버튼만으로 끝까지 해 보고, 하다가 게임을 바꿔 본다.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, describe, test } from 'node:test';
import { choose, open, playOne, sleep, until, type Browser } from './browser.ts';
import { seeded } from './oracle.ts';

let html = '', js = '';
before(() => {
  const out = mkdtempSync(join(tmpdir(), 'pgf-')); execSync(`node scripts/build.ts ${out}`); html = readFileSync(`${out}/site/index.html`, 'utf8');
  js = `const from=Date.now(),clock=Date.now.bind(Date);Date.now=()=>from+(clock()-from)*40;const fastTimeout=(f,ms,...a)=>window.setTimeout(f,ms/40,...a);${readFileSync(`${out}/site/main.js`, 'utf8').replaceAll(/setTimeout\(/g, 'fastTimeout(')}`;
});
const doc = (b: Browser) => b.dom.window.document, round = (b: Browser) => +(b.text().match(/([\d,]+)번째 판/)?.[1] ?? 0);
const start = async (game: string, size: number, edits: [string, string][] = []) => {
  const b = open(html, js, 'http://solo.test/'); await until(() => doc(b).querySelector('[data-what=mode]')); choose(b, 'mode', 'solo'); choose(b, 'game', game); choose(b, 'size', String(size)); b.click('onward');
  for (const [k, v] of edits) { choose(b, 'edit', `ask:${k}`); choose(b, k, v); } b.click('solo'); await until(() => doc(b).getElementById('felt'), 5000, '테이블'); return b;
};
const go = async (b: Browser, r: () => number, ok: () => boolean, look: () => void = () => {}, ms = 45000) => { const did = new Set<string>(), end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw new Error('멈춤: ' + b.text().slice(0, 400)); const x = playOne(b, r); if (x) did.add(x); await sleep(6); look(); assert.ok(!/NaN|undefined|null|\[object|\$\{/.test(b.text()), b.text()); } return did; };

describe('카드 게임 화면', { concurrency: true }, () => {
  for (const size of [2, 4, 8]) test(`도둑잡기 ${size}명`, async () => {
    const b = await start('oldmaid', size), r = seeded(size), seen = new Set<string>(); let lifts = 0;
    const did = await go(b, r, () => round(b) > 3, () => { if (/도둑은|내가 도둑/.test(b.text())) seen.add('도둑'); const up = doc(b).querySelector('.me [aria-pressed=true]'); if (up) { seen.add('내 카드 올림'); assert.equal(doc(b).querySelectorAll('#felt .from .up').length, 1, '올린 카드는 가운데에서도 올라가 보인다'); } if (doc(b).querySelector('#felt .pair')) seen.add('짝');
      const free = doc(b).querySelector<HTMLElement>('.me [data-do=lift][aria-pressed=false]'); if (free && !up && lifts++ < 40) free.click();
      const mine = [...doc(b).querySelectorAll('.me .spread .card')].map(x => x.getAttribute('aria-label')!); assert.equal(new Set(mine).size, mine.length); const kinds = mine.map(x => x.replace(/.* /, '')); assert.equal(new Set(kinds).size, kinds.length, '짝은 남아 있지 않다 ' + mine);
      for (const x of doc(b).querySelectorAll('[data-do=take]')) assert.match(x.getAttribute('aria-label')!, /^\d+번째 카드(, 올라와 있음)?$/, '남의 카드가 무엇인지 화면에 없다'); });
    assert.ok(did.has('take') && did.has('next'), [...did].join()); for (const x of ['도둑', '짝', ...size === 4 ? ['내 카드 올림'] : []]) assert.ok(seen.has(x), x); assert.equal(doc(b).querySelectorAll('.pod').length, size - 1);
    b.click('help'); assert.match(b.text(), /조커는 한 장뿐/); b.click('close'); b.click('menu'); assert.match(b.text(), /\d+판 중 도둑 \d+번/); b.click('end'); b.click('end'); await go(b, r, () => /오늘의 결과/.test(b.text())); assert.match(b.text(), /도둑 \d+번.*AI (하수|중수|고수)/); assert.deepEqual(b.errors, []); b.close();
  });
  for (const [size, edits] of [[2, [['shout', 'off']]], [4, []], [8, [['finish', 'last'], ['shield', 'on'], ['bust', '15']]]] as [number, [string, string][]][]) test(`원카드 ${size}명`, async () => {
    const b = await start('onecard', size, edits), r = seeded(size + 1), seen = new Set<string>();
    const did = await go(b, r, () => round(b) > (size === 8 ? 1 : 3), () => { if (/ 1등|내가 1등/.test(b.text())) seen.add('1등'); if (b.has('shout')) seen.add('외침'); if (doc(b).querySelector('.debt')) seen.add('공격'); if (doc(b).querySelector('.say .mark')) seen.add('무늬'); assert.equal(b.has('suit') !== null, doc(b).querySelector('.me .picked') !== null, '무늬 고르기는 7을 낼 때만'); });
    assert.ok(did.has('play') && did.has('next'), [...did].join()); assert.ok(seen.has('1등') && seen.has('공격'), [...seen].join()); assert.equal(seen.has('외침'), size !== 2); if (size > 2) assert.ok(did.has('draw'));
    b.click('help'); assert.match(b.text(), /무늬나 숫자가 같은 카드/); assert.equal(/3을 내면 공격이 사라져요/.test(b.text()), size === 8); b.click('close'); b.click('menu'); b.click('end'); b.click('end'); await go(b, r, () => /오늘의 결과/.test(b.text())); assert.match(b.text(), /1등 \d+번/); assert.deepEqual(b.errors, []); b.close();
  });
  test('하다가 메뉴에서 게임을 바꾸고, 새로고침하고, 결과를 게임마다 본다', async () => {
    const b = await start('oldmaid', 4), r = seeded(9); await go(b, r, () => round(b) >= 2); b.click('menu'); b.click('game', 'onecard'); await until(() => /다음 판부터 원카드예요/.test(b.text()), 3000, '게임 바꾸기'); b.click('shield', 'on'); b.click('close');
    await go(b, r, () => !!doc(b).querySelector('.g-onecard')); await go(b, r, () => round(b) >= 4); b.click('menu'); b.click('game', 'poker'); b.click('close'); await go(b, r, () => !!doc(b).querySelector('.g-poker') && b.has('call') !== null); const n = round(b);
    const kept = Object.fromEntries(Object.entries({ ...b.dom.window.localStorage })) as Record<string, string>; assert.ok(Object.keys(kept).every(k => k.startsWith('pgf.'))); b.close();
    const c = open(html, js, 'http://solo.test/', kept); await until(() => c.has('resume')); c.click('resume'); await until(() => doc(c).querySelector('.g-poker')); assert.equal(round(c), n); await go(c, r, () => round(c) > n);
    c.click('menu'); assert.ok(!c.has('about'), '게임 중에는 없다'); c.click('close');
    c.click('menu'); c.click('end'); c.click('end'); await go(c, r, () => /오늘의 결과/.test(c.text())); for (const x of ['포커', '원카드', '도둑잡기']) assert.ok([...doc(c).querySelectorAll('.end h2')].some(h => h.textContent === x), x); c.click('home'); c.click('about'); assert.match(c.text(), /AGPL-3\.0.*소스 코드.*Copyright \(C\) 2026 HAWAWAIEE.*@pokertools\/engine.*jsqr.*Apache License.*qrcode-generator.*zod.*GNU AFFERO GENERAL PUBLIC LICENSE/); c.click('home'); assert.ok(c.has('choose')); assert.deepEqual([...b.errors, ...c.errors], []); c.close();
  });
});
