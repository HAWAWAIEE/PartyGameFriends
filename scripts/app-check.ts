// 안드로이드 가상 기기에 방장용 앱을 깔고, 진짜 앱이 연 방에 친구 둘이 들어가 함께 해 본다. 깃허브에서 돌린다.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { open, playOne, submit, until, type Browser } from '../test/browser.ts';

const APP = 'com.hawawaiee.partygamefriends', adb = (...a: string[]) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1 << 26 }), sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const shot = (name: string) => { mkdirSync('dist/shots', { recursive: true }); writeFileSync(`dist/shots/${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 })); };
/** 앱 안의 화면에서 코드를 돌린다 */
async function inside() {
  let name = ''; for (let i = 0; i < 60 && !name; i++) { name = adb('shell', 'cat', '/proc/net/unix').match(/webview_devtools_remote_\d+/)?.[0] ?? ''; if (!name) await sleep(1000); } assert.ok(name, '앱의 화면이 떴다'); adb('forward', 'tcp:9222', `localabstract:${name}`);
  let url = ''; for (let i = 0; i < 30 && !url; i++) { url = ((await (await fetch('http://127.0.0.1:9222/json')).json()) as { url: string; webSocketDebuggerUrl: string }[]).find(x => x.url.includes('partygamefriends'))?.webSocketDebuggerUrl ?? ''; if (!url) await sleep(500); }
  const ws = new WebSocket(url); await new Promise(r => { ws.onopen = r; }); let n = 0; const wait = new Map<number, (v: unknown) => void>(); ws.onmessage = e => { const m = JSON.parse(e.data as string); wait.get(m.id)?.(m); };
  return async <T>(code: string): Promise<T> => { const id = ++n, r = await new Promise<{ result: { result: { value: T }; exceptionDetails?: unknown } }>(done => { wait.set(id, done as (v: unknown) => void); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: code, returnByValue: true, awaitPromise: true } })); }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600)); return r.result.result.value; };
}
const split = (whole: string) => { const at = whole.lastIndexOf('<script>'), end = whole.indexOf('</script>', at); return [whole.slice(0, at) + whole.slice(end + 9), whole.slice(at + 8, end)] as const; };
const doc = (b: Browser) => b.dom.window.document, round = (b: Browser) => +(b.text().match(/([\d,]+)번째 판/)?.[1] ?? 0);
const cutOff = (b: Browser) => /다시 연결하는 중|연결이 끊겼어요/.test(b.text());

adb('install', '-r', 'dist/PartyGameFriends-check.apk'); adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`); let run = await inside(); await sleep(3000); shot('1-first');
console.log('화면', await run<string>('navigator.userAgent')); assert.equal(await run('typeof PhoneServer'), 'object');
await run(`(async () => { const q = s => document.querySelector(s), step = async s => { for (let i = 0; i < 100 && !q(s); i++) await new Promise(r => setTimeout(r, 50)); q(s).click(); await new Promise(r => setTimeout(r, 100)); };
  await step('[data-what=mode][data-k=friends]'); await step('[data-what=friends][data-k=near]'); await step('[data-what=near][data-k=make]'); await step('[data-what=game][data-k=poker]');
  for (let i = 0; i < 14 && !q('[data-do=near-make]'); i++) { const n = q('#name'); if (n) { n.value = '방장'; n.form.requestSubmit(); } else (q('[data-do=onward]') ?? q('[data-what=size][data-k="4"]') ?? q('.tile')).click(); await new Promise(r => setTimeout(r, 100)); }
  await step('[data-do=near-make]'); const n = q('#name'); if (n) { n.value = '방장'; n.form.requestSubmit(); await step('[data-do=near-make]'); } })()`);
let link = ''; for (let i = 0; i < 40 && !link; i++) { link = await run<string>(`document.querySelector('.calling .link')?.textContent ?? ''`); await sleep(500); } console.log('주소', link, await run('PhoneServer.addresses()')); await sleep(800); shot('2-qr'); assert.match(link, /^\d+\.\d+\.\d+\.\d+:4321$/);
adb('forward', 'tcp:4321', 'tcp:4321'); const HOME = 'http://127.0.0.1:4321', friends: Browser[] = [];
for (const name of ['지훈', '서연']) { const [html, js] = split(await (await fetch(HOME)).text()), b = open(html, js, HOME + '/'); await until(() => doc(b).getElementById('name'), 5000); submit(b, 'name', name); await until(() => doc(b).querySelector('.game'), 15000, name + ' 입장'); console.log(name, '입장'); friends.push(b); }
await run(`document.querySelector('[data-do=near-close]')?.click(); window.__b = { dom: { window }, has: w => document.querySelector('[data-do="' + w + '"]'), text: () => document.body.textContent, click: (w, k) => document.querySelector(k ? '[data-do="' + w + '"][data-k="' + k + '"]' : '[data-do="' + w + '"]').click() }; window.__auto = setInterval(() => { try { (${playOne.toString()})(window.__b, Math.random) } catch {} }, 150); 0`);
await until(() => { for (const b of friends) playOne(b, Math.random); return friends.every(b => round(b) >= 3); }, 90_000, '세 판'); console.log('함께', round(friends[0]), '번째 판'); shot('3-game'); assert.ok(friends[0].text().includes('방장') && friends[0].text().includes('서연'));
// 방장이 다른 앱을 보고, 화면까지 꺼도 방은 돈다
const watch = async (what: string, ms: number) => { const from = round(friends[0]), end = Date.now() + ms; let cut = 0; while (Date.now() < end) { for (const b of friends) { playOne(b, Math.random); if (cutOff(b)) cut++; } await sleep(50); } const more = round(friends[0]) - from; console.log(what, cut ? '끊김' : '안 끊김', '넘어간 판', more); return { cut, more }; };
// 임시: 뒤로 갔을 때 무엇이 멈추는지 본다
const svc = () => adb('shell', 'dumpsys', 'activity', 'services', APP).split('\n').filter(l => /ServiceRecord|oreground|startRequested|createTime/.test(l)).map(l => l.trim()).join(' | ');
const proc = () => adb('shell', 'dumpsys', 'activity', 'processes', APP).split('\n').filter(l => /isFrozen|frozen|curProcState|oom adj|curAdj|state: cur/i.test(l)).map(l => l.trim()).slice(0, 12).join(' | ');
console.log('앞에 있을 때', svc(), '\n', proc()); await run(`window.__n = [0, 0, 0]; setInterval(() => __n[0]++, 250); const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),250)']))); w.onmessage = () => __n[1]++; document.addEventListener('visibilitychange', () => __n[2]++); 0`);
adb('shell', 'input', 'keyevent', 'KEYCODE_HOME'); for (let i = 0; i < 6; i++) { await sleep(5000); const r = await Promise.race([run<string>('JSON.stringify([document.hidden, __n])'), sleep(3000).then(() => '대답 없음')]); console.log(`뒤로 ${(i + 1) * 5}초`, r, friends.map(b => [round(b), cutOff(b), b.text().slice(0, 60)]).join(' / ')); if (i === 1 || i === 5) console.log(svc(), '\n', proc()); }
console.log(adb('logcat', '-d').split('\n').filter(l => /partygamefriends|freez|chromium/i.test(l)).slice(-30).map(l => l.slice(0, 260)).join('\n')); process.exit(1);
adb('shell', 'input', 'keyevent', 'KEYCODE_HOME'); const home = await watch('다른 앱 45초:', 45_000); console.log(adb('shell', 'dumpsys', 'activity', 'services', APP).match(/isForeground=\S+/)?.[0]);
adb('shell', 'input', 'keyevent', 'KEYCODE_SLEEP'); await watch('화면 끔 45초:', 45_000); adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP'); adb('shell', 'wm', 'dismiss-keyguard'); adb('shell', 'am', 'start', '-n', `${APP}/.MainActivity`); await sleep(2000); shot('4-back');
// 앱을 완전히 껐다 켜면 하던 방을 이어서 연다
const was = round(friends[0]); adb('shell', 'am', 'force-stop', APP); await sleep(3000); adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`); run = await inside(); await sleep(2500); await run(`(async () => { const q = s => document.querySelector(s); for (const s of ['[data-what=mode][data-k=friends]', '[data-what=friends][data-k=near]', '[data-do=near-resume]']) { for (let i = 0; i < 60 && !q(s); i++) await new Promise(r => setTimeout(r, 50)); q(s).click(); } })()`);
await until(() => friends.every(b => !cutOff(b)), 30_000, '저절로 이어짐'); await sleep(1000); assert.ok(round(friends[0]) >= was); console.log('앱을 껐다 켠 뒤', round(friends[0]), '번째 판부터 이어짐'); shot('5-again');
assert.equal(home.cut, 0, '다른 앱을 봐도 안 끊긴다'); assert.ok(home.more > 0, '다른 앱을 봐도 판이 넘어간다'); console.log('ALL OK'); process.exit(0);
