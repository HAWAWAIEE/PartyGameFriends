import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';

const SRC = resolve(import.meta.dirname, '../src');
/** DESIGN.md 3장의 화살표. 여기 없는 방향으로 부르면 실패한다. 코어 안에서만 쓰는 이름은 core를 뺀 폴더 이름이다 */
const CORE: Record<string, string[]> = {
  contracts: [], policy: ['contracts'], room: ['contracts', 'policy'], host: ['contracts', 'policy', 'room'], screen: ['contracts'], client: ['contracts', 'policy', 'host', 'screen'],
};
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts')).map(f => ({ f, at: f.split(sep), text: readFileSync(join(SRC, f), 'utf8') }));
const calls = (f: string, text: string) => [...text.matchAll(/(?:from|import) '(\.[^']+)'/g)].map(([, spec]) => relative(SRC, resolve(dirname(join(SRC, f)), spec)).split(sep));

test('코어는 게임도 앱도 모르고, 안에서는 정해진 방향으로 공개 진입점만 부른다', () => {
  for (const { f, at, text } of files.filter(x => x.at[0] === 'core')) for (const to of calls(f, text)) {
    assert.equal(to[0], 'core', `${f}가 코어 밖을 부른다: ${to.join('/')}`); if (to[1] === at[1]) continue;
    assert.ok(CORE[at[1]].includes(to[1]), `${f} -> ${to.join('/')}`); assert.deepEqual(to.slice(2), ['index.ts'], `${f}는 ${to[1]}의 안쪽 파일을 부른다`);
  }
  // 코어에 게임 이름이 적혀 있으면 게임마다 코어를 고치게 된다
  for (const { f, text } of files.filter(x => x.at[0] === 'core')) assert.ok(!/['"`.](poker|holdem|onecard|oldmaid)\b/i.test(text), `${f}에 특정 게임이 적혀 있다`);
});
test('게임은 코어의 규격과 화면 도구, 같은 묶음의 common만 부른다. 다른 게임은 모른다', () => {
  for (const { f, at, text } of files.filter(x => x.at[0] === 'games' && x.at.length > 3)) for (const to of calls(f, text)) {
    if (to[0] === 'core') { assert.ok(['contracts', 'screen'].includes(to[1]) && to[2] === 'index.ts', `${f} -> ${to.join('/')}`); continue; }
    assert.ok(to[0] === 'games' && to[1] === at[1] && (to[2] === at[2] || (to[2] === 'common' && ['index.ts', 'screen.ts'].includes(to[3]))), `${f} -> ${to.join('/')}`);
  }
});
test('규칙 쪽은 화면을 모른다. 방 서버와 방장 폰에서도 돌아야 한다', () => {
  for (const { f, text } of files.filter(x => x.at[0] === 'games' && !x.at.includes('screen') && !/common.(cards|around|tallyview|sounds|screen|engine.\w+)\.ts$|screens\.ts$/.test(x.f))) {
    for (const to of calls(f, text)) assert.ok(!to.includes('screen') && !/common.(screen|cards)\.ts$/.test(join(...to)), `${f} -> ${to.join('/')}`); assert.ok(!/\b(document|window|Date\.now|Math\.random|setTimeout|fetch)\b/.test(text.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')), `${f}가 바깥 세계를 부른다`);
  }
});
test('폰끼리 잇는 코드와 Cloudflare 코드는 제 폴더에만 있다', () => {
  for (const { f, text } of files) {
    if (!f.startsWith(join('core', 'host', 'near')) && f !== join('core', 'client', 'near.ts')) assert.ok(!/RTCPeerConnection/.test(text), `${f}에 폰끼리 잇는 코드가 있다`);
    if (!f.startsWith(join('core', 'host', 'cloudflare'))) assert.ok(!/cloudflare:workers|DurableObject/.test(text), `${f}에 Cloudflare 코드가 있다`);
  }
});
