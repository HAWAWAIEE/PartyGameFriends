// 칩의 움직임. 판에서 일어난 일(PokerEvent)을 보고 칩을 날린다. 금액은 언제나 받은 화면의 값으로 끝난다.
import { num } from '../../../../core/screen/index.ts';
import type { PlayerView, Seat } from '../contracts.ts';
import { bankOf, handful, oneChip, potOf } from './chips.ts';
import { STREET } from './table.ts';
import { clink, sound, soundOf } from './sounds.ts';

const FLY = 430, GAP = 45, RAIN = 32;      // 칩 하나가 나는 시간, 베팅 칩 사이, 딴 칩 사이
const LOOK = 500;                          // 결과를 볼 시간
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (q: string) => document.querySelector<HTMLElement>(q);

let view: PlayerView | null = null, inPot = 0, flying = 0;
const coming = new Map<Seat, number>();    // 땄지만 아직 날아오는 중인 칩
let timers: ReturnType<typeof setTimeout>[] = [];
const later = (ms: number, fn: () => void) => { timers.push(setTimeout(fn, ms)); };

function reset() { timers.forEach(clearTimeout); timers = []; flying = 0; coming.clear(); $('#fx')?.replaceChildren(); setVar('--wait', 0); settling(false); }
/** 결과가 막 나온 동안만 강조와 탈락의 움직임을 켠다. 늘 켜 두면 화면을 새로 그릴 때마다 다시 움직인다 */
const settling = (on: boolean) => $('.game')?.classList.toggle('settle', on);
const setVar = (name: string, ms: number) => $('.game')?.style.setProperty(name, `${ms}ms`);
const potNow = () => view?.phase === 'playing' ? view.pot : 0;
function settle() { flying = 0; coming.clear(); inPot = potNow(); paint(); }
const fill = (el: HTMLElement | null, n: number, html: (n: number) => string) => { if (el && el.dataset.n !== String(n)) { el.dataset.n = String(n); el.innerHTML = html(n); } };

/** 지금 보여야 할 만큼 칩을 그린다. 테이블을 새로 그린 뒤마다 부른다 */
export function paint() {
  if (!view) return;
  fill($('#heap'), inPot, potOf); const pot = $('#potnum'); if (pot) pot.textContent = num(inPot);
  for (const s of view.seats) if (s) {
    const n = s.stack - (coming.get(s.seat) ?? 0); fill($(`[data-bank="${s.seat}"]`), n, bankOf);
    const t = $(`[data-stack="${s.seat}"]`); if (t && t.textContent !== num(n)) t.textContent = num(n);
  }
}
function middleOf(el: HTMLElement | null): { x: number; y: number } | null {
  const layer = $('#fx'); if (!el || !layer) return null;
  const a = el.getBoundingClientRect(), b = layer.getBoundingClientRect(); return { x: a.left + a.width / 2 - b.left, y: a.top + a.height * .6 - b.top };
}
const spread = (n: number) => (Math.random() - .5) * 2 * n;
function fly(chip: number, from: HTMLElement | null, to: HTMLElement | null, wide: number, landed: () => void) {
  const a = middleOf(from), b = middleOf(to), layer = $('#fx'); flying++;
  let el: HTMLElement | null = null; const ms = FLY + Math.random() * 90;
  if (a && b && layer) {
    el = document.createElement('i'); el.className = 'chip'; el.innerHTML = oneChip(chip); const x = a.x + spread(wide), y = a.y + spread(wide / 3), dx = b.x + spread(9) - x, dy = b.y + spread(5) - y;
    el.style.left = `${x}px`; el.style.top = `${y}px`; layer.append(el);
    const turn = spread(50), up = 22 + Math.hypot(dx, dy) * .12;
    // 포물선을 따라 떠올랐다 내려앉는다
    el.animate(Array.from({ length: 9 }, (_, i) => { const t = i / 8, lift = 4 * t * (1 - t); return { transform: `translate(${dx * t}px,${dy * t - up * lift}px) rotate(${turn * lift}deg) scale(${1 + .25 * lift})` }; }), { duration: ms, easing: 'cubic-bezier(.3,.2,.4,1)', fill: 'forwards' });
  }
  later(ms, () => { el?.remove(); flying--; clink(); landed(); if (!flying && !coming.size && inPot !== potNow()) inPot = potNow(); paint(); });
}
const bank = (s: Seat) => $(`[data-bank="${s}"]`);

/** 테이블을 떠난다 */
export function stop() { reset(); view = null; inPot = 0; }
/** 새 소식을 움직임과 소리로. 다 끝날 때까지 걸리는 시간을 돌려준다 */
export function play(before: PlayerView | null, now: PlayerView): number {
  const sameHand = before !== null && before.handNo === now.handNo; view = now;
  if (!sameHand) { reset(); inPot = 0; }
  const news = now.log.slice(sameHand ? before.log.length : 0), puts = news.flatMap(e => (e.type === 'blind' || e.type === 'acted') && e.put > 0 ? [e] : []);
  const wins = new Map<Seat, number>(); for (const e of news) if (e.type === 'potWon' || e.type === 'refund') wins.set(e.seat, (wins.get(e.seat) ?? 0) + e.amount);
  const quiet = !before || puts.length > 8 || document.hidden;
  const still = quiet || now.phase === 'idle' || now.phase === 'ended' || calm(); if (still) { reset(); settle(); }
  if (!quiet) news.flatMap(e => soundOf(e) ?? []).forEach((s, i) => { if (i) later(i * 160, () => sound(s)); else sound(s); });
  // 처음 들어왔거나 한참 끊겼다 돌아왔으면 지난 일은 보여 주지 않는다
  if (still) return 0; let busy = 0;
  puts.forEach((e, i) => handful(e.put, 1, 14).forEach((c, k) => later(i * 160 + k * GAP, () => fly(c.chip, bank(e.seat), $('#heap'), 6, () => { inPot += c.worth; }))));
  if (wins.size) {
    const opened = news.filter(e => e.type === 'streetOpened' && e.street !== 'showdown' && e.street !== 'draw' && e.street !== 'postdraw').length, shown = now.seats.some(s => s?.cards);
    const wait = (puts.length ? 160 * puts.length + FLY : 0) + (opened > 1 ? (opened - 1) * STREET + 300 : 0) + (shown ? LOOK : 150);
    setVar('--wait', wait); settling(true); busy = wait + 1100;
    for (const [s, n] of wins) coming.set(s, n);
    later(wait + 1000, () => { setVar('--wait', 0); settling(false); });
    later(wait, () => {
      for (const [seat, n] of wins) {
        const rain = handful(n, 12, 30);
        rain.forEach((c, k) => later(k * RAIN, () => { inPot = Math.max(0, inPot - c.worth); fly(c.chip, $('#heap'), bank(seat), 24, () => {
          const left = (coming.get(seat) ?? 0) - c.worth; if (left > 0) coming.set(seat, left); else { coming.delete(seat); bank(seat)?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.22)' }, { transform: 'scale(1)' }], { duration: 260 }); }
        }); }));
        if (seat === now.me?.seat && now.log.some(e => e.type === 'potWon' && e.seat === seat)) later(rain.length * RAIN * .5 + FLY, () => gain(seat, n));
      }
    });
  }
  paint(); return busy;
}
function gain(seat: Seat, n: number) {
  const at = middleOf(bank(seat)), layer = $('#fx'); if (!at || !layer) return;
  const el = document.createElement('b'); el.className = 'gain'; el.textContent = `+${num(n)}`; el.style.left = `${at.x}px`; el.style.top = `${at.y}px`; layer.append(el);
  el.animate([{ transform: 'translate(-50%,-60%) scale(.6)', opacity: 0 }, { transform: 'translate(-50%,-190%) scale(1.15)', opacity: 1, offset: .25 }, { transform: 'translate(-50%,-190%) scale(1)', opacity: 1, offset: .75 }, { transform: 'translate(-50%,-260%) scale(1)', opacity: 0 }], { duration: 1500, fill: 'forwards' });
  later(1500, () => el.remove());
}
