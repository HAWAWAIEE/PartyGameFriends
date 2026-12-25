// 코드를 다 읽은 사람이 악용할 수 있는 곳을 막아 두었는지 확인한다
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import type { ServerMessage } from '../src/core/contracts/index.ts';
import { doorOf, mayCreate, smallBody } from '../src/core/host/cloudflare/door.ts';
import { policy } from '../src/core/policy/index.ts';
import { merge, type PokerView } from '../src/games/card/poker/contracts.ts';
import { easy, Player, Table } from './table.ts';

const ROOT = resolve(import.meta.dirname, '..'), read = (f: string) => readFileSync(join(ROOT, f), 'utf8');
/** 비밀값처럼 생긴 글자 */
const SECRET = [/-----BEGIN [A-Z ]*PRIVATE KEY/, /\bA(KIA|SIA)[0-9A-Z]{16}\b/, /\bgh[pousr]_\w{30,}|github_pat_\w{30,}/, /\bAIza[\w-]{35}/, /\bxox[abprs]-[\w-]{10,}/, /\bsk-[\w-]{20,}/, /\b[rs]k_(live|test)_\w{16,}/,
  /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}/, /\bnpm_\w{30,}/, /account_id|zone_id/i, /https?:\/\/[^/\s:@"']+:[^/\s@"']+@/, /(?<![0-9a-f])[0-9a-f]{32,64}(?![0-9a-f])/i, /\b(secret|password|token|api_?key|room_?key)["']?\s*[:=]\s*["'`][^"'`$]{8,}["'`]/i, /env\.\w+\s*(\?\?|\|\|)\s*["'`]\w/];

test('저장소의 파일에 비밀값이 없고, 비밀 파일은 올라가지 않는다', () => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter(f => f !== 'package-lock.json' && f !== 'test/safety.test.ts' && existsSync(join(ROOT, f)));
  assert.ok(files.length > 40);
  for (const f of files) for (const p of SECRET) assert.ok(!p.test(read(f)), `${f}에 비밀값처럼 보이는 글자가 있다: ${p}`);
  for (const f of ['.dev.vars', '.dev.vars.production', '.env', '.env.local', '.wrangler/x', 'my.pem']) execFileSync('git', ['check-ignore', '-q', f], { cwd: ROOT });
  assert.ok(SECRET.some(p => p.test('const token = "abcdefgh12345678"')) && SECRET.some(p => p.test('0123456789abcdef'.repeat(2))), '찾는 규칙이 살아 있다');
  const config = read('wrangler.jsonc'); assert.ok(!/"vars"/.test(config)); assert.match(config, /"required": \["ROOM_KEY"\]/); assert.ok(!config.includes('LOCAL_OPEN')); assert.ok(!/LOCAL_OPEN/.test(JSON.parse(read('package.json')).scripts.deploy));
});

test('방장 암호를 안 정했거나 짧으면 열지 않고 닫는다', async () => {
  const key = 'k'.repeat(policy.door.keyLength);
  assert.equal(doorOf({}), 'closed'); assert.equal(doorOf({ ROOM_KEY: '' }), 'closed'); assert.equal(doorOf({ ROOM_KEY: key.slice(1) }), 'closed'); assert.equal(doorOf({ ROOM_KEY: key.slice(1), LOCAL_OPEN: 'yes' }), 'closed');
  assert.equal(doorOf({ ROOM_KEY: key }), 'key'); assert.equal(doorOf({ LOCAL_OPEN: 'yes' }), 'open'); assert.equal(doorOf({ ROOM_KEY: key, LOCAL_OPEN: 'yes' }), 'key');
  assert.equal(await mayCreate({}, undefined), false); assert.equal(await mayCreate({}, ''), false); assert.equal(await mayCreate({ ROOM_KEY: key }, undefined), false); assert.equal(await mayCreate({ ROOM_KEY: key }, key + 'k'), false); assert.equal(await mayCreate({ ROOM_KEY: key }, key), true);
  for (const [n, ok] of [['100', true], ['2048', true], ['2049', false], ['0', false], ['x', false]] as const) assert.equal(smallBody(new Headers({ 'content-length': n })), ok); assert.equal(smallBody(new Headers()), false);
});

for (const game of ['holdem', 'draw'] as const) test(`받은 메시지 어디에도 남의 패나 덱이 없다: ${game}`, async () => {
  const t = new Table(21); let seen = 0, hidden = 0;
  t.onMessage = (p, m: ServerMessage) => {
    if (m.type !== 'view') return; const v = merge(m.room, m.view as PokerView), mine = v.me?.cards ?? [], open = [...v.board, ...v.seats.flatMap(s => s?.cards ?? [])];
    for (const [c] of JSON.stringify(m).matchAll(/(?<=")[2-9TJQKA][shdc](?=")/g)) { assert.ok(mine.includes(c) || open.includes(c), `보이면 안 되는 카드 ${c}`); seen++; }
    if (v.phase === 'playing') for (const s of v.seats) if (s) assert.equal(s.cards, null, '치는 중에는 아무 패도 공개하지 않는다');
    // 정말로 숨길 것이 있었는지: 같은 순간 저장본에는 다른 카드가 있다
    if (v.phase === 'playing' && [...t.text!.matchAll(/(?<=")[2-9TJQKA][shdc](?=")/g)].some(([c]) => !mine.includes(c) && !open.includes(c))) hidden++;
    if (p.screen.member.role === 'guest') { assert.equal(m.host, null); assert.ok(!JSON.stringify(m).includes(t.state.members[0].id), '방장의 초대 번호'); }
  };
  const { p } = await t.open(game), f = new Player(t); await f.join(await p.invite('지훈')); const all = [p, f];
  await t.until(() => { for (const x of all) { if (x.screen.member.out) void x.rebuy(); if (x.myTurn) void x.act(easy(x)).catch(() => {}); } return t.state.round >= 25; }, 20000);
  assert.ok(seen > 1000 && hidden > 200, `${seen} ${hidden}`);
});

test('초대 없이 쌓이는 연결, 너무 많은 화면, 쏟아지는 메시지를 끊는다', async () => {
  const t = new Table(8), { p } = await t.open(), link = await p.invite('지훈');
  const idle = Array.from({ length: 40 }, () => new Player(t)); await t.room.host.exists();
  const left = idle.filter(x => !x.closed).length; assert.ok(left > 0 && left <= policy.door.waiting, String(left)); assert.equal(p.closed, null, '치던 사람은 그대로');
  const f = new Player(t); await f.join(link); assert.ok(f.screen); // 그래도 초대받은 친구는 들어온다
  const tabs = Array.from({ length: 6 }, () => new Player(t)); for (const x of tabs) await x.join(link);
  assert.equal([f, ...tabs].filter(x => !x.closed).length, policy.door.tabs); assert.equal(tabs.at(-1)!.closed, null); assert.equal(p.screen.host!.invites[0].online, true);
  const noisy = tabs.at(-1)!; for (let i = 0; i < policy.door.messages + 5; i++) await noisy.send({ type: 'next' });
  assert.equal(noisy.closed, 'busy'); assert.equal(p.closed, null); const got = noisy.got.length; await noisy.send({ type: 'next' }); assert.equal(noisy.got.length, got);
  for (const x of tabs.slice(0, -1)) await x.conn.close(); assert.equal(p.screen.host!.invites[0].online, false);
});

test('방장의 허용은 기다리던 기기 하나에만 통한다', async () => {
  const t = new Table(9), { p } = await t.open(), link = await p.invite('지훈'), f = new Player(t); await f.join(link);
  const thief = new Player(t), phone = new Player(t); await thief.join(link, 'thief-device'.padEnd(20, 't')); await phone.join(link, 'phone-device'.padEnd(20, 'p'));
  assert.equal(thief.closed, 'busy'); await p.host({ do: 'allowDevice', member: link.member, allow: true });
  assert.ok(phone.screen); assert.equal(thief.screen, undefined); await thief.join(link, 'thief-device'.padEnd(20, 't')); assert.equal(thief.screen, undefined);
});
