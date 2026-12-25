// 진짜 화면 코드를 jsdom에서 돌린다. 버튼을 찾아 누르고, 보이는 글자로 확인한다.
import { JSDOM, VirtualConsole } from 'jsdom';
import { noMail } from './mailman.ts';
import { wave } from '../src/core/screen/index.ts';
import '../src/games/card/common/sounds.ts';
import '../src/games/card/poker/screen/sounds.ts';
import '../src/games/arcade/tails/screen/sounds.ts';
export const SOUNDS = ['knock', ...['raise', 'allIn', 'call', 'check', 'fold', 'chip'].map(s => `poker.${s}`), ...['put', 'take', 'hit', 'call', 'good', 'bad'].map(s => `card.${s}`), ...['eat', 'bite', 'ouch', 'pop', 'got', 'trick', 'win', 'end'].map(s => `tails.${s}`)];
export interface Browser { dom: JSDOM; errors: string[]; played: string[]; wrote: string[]; text(): string; has(what: string): HTMLElement | null; click(what: string, k?: string): void; close(): void }
export function open(html: string, js: string, url: string, storage?: Record<string, string>, extra: Record<string, unknown> = {}): Browser {
  const errors: string[] = [], vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(String((e as Error & { cause?: Error }).cause?.stack ?? e))); vc.on('error', (...a) => errors.push(a.join(' ')));
  const dom = new JSDOM(html.replace(/<link rel="stylesheet"[^>]*>/g, '').replace(/<script type="module"[^>]*>[\s\S]*?<\/script>/g, ''), { url, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window as unknown as Record<string, unknown> & typeof dom.window;
  Object.defineProperty(w, 'crypto', { value: globalThis.crypto }); w.structuredClone = structuredClone; w.TextEncoder = TextEncoder; w.Uint8Array = Uint8Array; w.Uint32Array = Uint32Array;
  w.fetch = (async (u: string, o?: RequestInit) => fetch(new URL(u, url), { ...o, headers: { ...(o?.headers as object), origin: new URL(url).origin } })) as typeof fetch;
  (w.HTMLElement.prototype as unknown as { animate: unknown }).animate = () => ({});
  // jsdom에는 그림판이 없다. 그린 횟수와 쓴 글자만 센다
  const wrote: string[] = []; w.HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) { if (!this.id) return null; return new Proxy({}, { get: (_, k) => k === 'measureText' ? () => ({ width: 30 }) : k === 'fillText' ? (t: string) => { wrote.push(t); if (wrote.length > 500) wrote.shift(); } : () => {}, set: () => true }) as never; } as never;
  for (const k of ['clientWidth', 'clientHeight']) Object.defineProperty(w.HTMLElement.prototype, k, { configurable: true, get(this: HTMLElement) { return this.className === 'tails-field' ? 400 : 0; } });
  const played: string[] = [], RATE = 48000, long = Object.fromEntries(SOUNDS.map(k => [wave(k, RATE).length, k]));
  w.AudioContext = class { state = 'running'; sampleRate = RATE; destination = {}; createBuffer(_: number, n: number) { return { n, copyToChannel() {} }; } createBufferSource() { return { buffer: null as { n: number } | null, playbackRate: { value: 1 }, connect() {}, start() { played.push(long[this.buffer!.n]); } }; } };
  for (const [k, v] of Object.entries(storage ?? {})) w.localStorage.setItem(k, v);
  w.WebSocket = noMail(w.WebSocket as typeof WebSocket); Object.assign(w, extra); w.eval(js);
  const has = (what: string) => w.document.querySelector<HTMLElement>(`[data-do="${what}"]`);
  return {
    dom, errors, played, wrote, has, text: () => w.document.body.textContent!.replace(/\s+/g, ' '),
    click: (what, k) => { const el = k ? w.document.querySelector<HTMLElement>(`[data-do="${what}"][data-k="${k}"]`) : has(what); if (!el) throw new Error(`버튼 없음: ${what} / ${w.document.body.textContent!.replace(/\s+/g, ' ').slice(0, 300)}`); el.click(); },
    close: () => w.close(),
  };
}
/** 화면에 보이는 칩: 자리마다 가진 칩, 가운데 칩, 날아가는 중인 개수 */
export function chips(b: Browser) {
  const d = b.dom.window.document, n = (e: Element | null) => Number((e as HTMLElement | null)?.dataset.n ?? 0);
  return { banks: [...d.querySelectorAll('[data-bank]')].map(n), pot: n(d.getElementById('heap')), flying: d.querySelectorAll('#fx .chip').length };
}
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export async function until(ok: () => unknown, ms = 15000, what = '') { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw new Error('시간 초과 ' + what); await sleep(15); } }
/** 첫 화면의 고르기 버튼 하나 */
export function choose(b: Browser, what: string, k: string) { const el = b.dom.window.document.querySelector<HTMLButtonElement>(`[data-do="choose"][data-what="${what}"][data-k="${k}"]`); if (!el) throw new Error(`고를 것 없음: ${what} ${k} / ${b.text().slice(0, 300)}`); el.click(); }
export function submit(b: Browser, id: string, value: string) { const i = b.dom.window.document.getElementById(id) as HTMLInputElement; i.value = value; i.form!.dispatchEvent(new b.dom.window.Event('submit', { bubbles: true, cancelable: true })); }
/** 첫 화면부터 마지막 확인 화면까지 하나씩 고른다 */
export function setUp(b: Browser, o: { game?: string; size?: number; blinds?: string; buyIn?: number; name?: string } = {}) {
  choose(b, 'mode', o.name ? 'friends' : 'solo'); if (o.name) { choose(b, 'friends', 'far'); choose(b, 'far', 'make'); }
  choose(b, 'game', 'poker'); choose(b, 'variant', o.game ?? 'holdem'); choose(b, 'size', String(o.size ?? 6)); choose(b, 'blinds', o.blinds ?? '5/10'); choose(b, 'buyin', String(o.buyIn ?? 1000)); b.click('onward'); if (o.name) submit(b, 'name', o.name);
}
/** 지금 할 수 있는 일을 하나 한다. 했으면 그 이름을 돌려준다 */
export function playOne(b: Browser, r: () => number): string | null {
  if (b.has('answer') && r() < .5) { b.click('answer', r() < .5 ? 'yes' : 'no'); return 'answer'; }
  if (b.has('call-any') && !b.has('next')) { b.click('call-any'); return 'call-any'; }
  if (b.has('call-seat') && r() < .1) { b.click('call-seat'); return 'call-seat'; }
  for (const x of ['rebuy', 'next']) if (b.has(x)) { b.click(x); return x; }
  if (b.has('discard')) { const n = Math.floor(r() * 4); for (let i = 0; i < n; i++) b.dom.window.document.querySelector<HTMLElement>(`[data-do="pick"][data-i="${i}"]`)!.click(); b.click('discard'); return 'discard'; }
  if (b.has('openraise') && r() < .15) { b.click('openraise'); b.dom.window.document.querySelectorAll<HTMLElement>('[data-do="amount"]')[Math.floor(r() * 3)].click(); b.click('raise'); return 'raise'; }
  // 원카드와 도둑잡기
  const doc = b.dom.window.document, one = (q: string) => { const all = [...doc.querySelectorAll<HTMLElement>(q)]; return all[Math.floor(r() * all.length)]; };
  if (b.has('shout') && r() < .3) { b.click('shout'); return 'shout'; }
  const lift = one('.me [data-do=lift]'); if (lift && r() < .1) { if (r() < .5) { lift.click(); return 'lift'; } b.click('mix'); return 'mix'; }
  const take = one('[data-do=take]'); if (take) { take.click(); return 'take'; }
  const suit = one('[data-do=suit]'); if (suit) { if (r() < .1) { b.click('unpick'); return 'unpick'; } suit.click(); return 'suit'; }
  if (b.has('stop') && r() < .2) { b.click('stop'); return 'stop'; }
  const play = one('.me [data-do=play]'); if (play && r() < .95) { play.click(); return 'play'; }
  if (b.has('draw')) { b.click('draw'); return 'draw'; }
  if (b.has('call')) { const w = !/체크/.test(b.has('call')!.textContent!) && r() < .4 ? 'fold' : 'call'; b.click(w); return w; }
  return null;
}
