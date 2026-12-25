// 카드가 날아가고 뒤집히는 연출. 규칙과 상관없다. 화면은 이미 끝난 모습이고, 카드가 닿을 때까지 그 자리만 가려 둔다.
import { back, card } from '../cards.ts';
import type { Card } from '../deck.ts';
import type { Feel } from './feel.ts';
import { boxOf, find, type Box } from './spots.ts';

export interface Move {
  from: string; to: string;
  /** 앞면. 없으면 뒷면으로만 난다. 숨겨야 할 카드라면 게임은 이 값을 애초에 갖고 있지 않다 */
  card?: Card | null;
  /** 날면서 뒤집는다: up은 앞면으로, down은 뒷면으로 */
  turn?: 'up' | 'down';
  /** 이 자리에 앉은 사람이 놓았다. 들고 있던 카드가 있으면 거기서부터 난다. 몇 번째를 집었을 때만인지는 held로 */
  by?: number; held?: number;
  delay?: number; ms?: number;
  /** 날아가서 사라진다 */
  gone?: boolean;
}
export const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Flights {
  #feel: Feel; #timers = new Set<ReturnType<typeof setTimeout>>();
  /** 카드가 아직 닿지 않은 자리 */
  readonly hidden = new Map<string, number>();
  constructor(feel: Feel) { this.#feel = feel; }
  #later(ms: number, fn: () => void) { const t = setTimeout(() => { this.#timers.delete(t); fn(); }, ms); this.#timers.add(t); }
  /** 다 끝날 때까지 걸리는 시간 */
  play(moves: Move[], from: (m: Move) => Box | null, layer: HTMLElement | null, settled: () => void): number {
    let last = 0; if (!layer || calm() || document.hidden) return 0;
    for (const m of moves) {
      const a = from(m), b = boxOf(find(m.to)); if (!a || !b) continue; const ms = m.ms ?? (m.from === m.to ? this.#feel.turnMs : this.#feel.flyMs), delay = m.delay ?? 0, end = delay + ms; last = Math.max(last, end);
      if (!m.gone) this.hidden.set(m.to, (this.hidden.get(m.to) ?? 0) + 1);
      this.#later(delay, () => this.#one(layer, m, a, b, ms));
      this.#later(end, () => { if (m.gone) return; const n = (this.hidden.get(m.to) ?? 1) - 1; if (n > 0) this.hidden.set(m.to, n); else this.hidden.delete(m.to); settled(); });
    }
    if (last) settled(); return last;
  }
  #one(layer: HTMLElement, m: Move, a: Box, b: Box, ms: number) {
    const el = document.createElement('div'); el.className = 'flying'; el.style.cssText = `left:${b.x}px;top:${b.y}px;--w:${b.w}px`;
    const face = m.card ? card(m.card) : '', two = !!m.card && !!m.turn; el.innerHTML = two ? back + face : m.card ? face : back; layer.append(el);
    const dx = a.x - b.x, dy = a.y - b.y, k = a.w / b.w, far = Math.hypot(dx, dy), up = far ? 12 + far * .1 : 10, lean = Math.max(-14, Math.min(14, -dx * .06));
    el.animate(Array.from({ length: 9 }, (_, i) => { const t = i / 8, left = 1 - t, lift = 4 * t * left; return { transform: `translate(${dx * left}px,${dy * left - up * lift}px) rotate(${lean * lift}deg) scale(${(k * left + t) * (1 + .1 * lift)})`, opacity: m.gone && i === 8 ? 0 : 1 }; }), { duration: ms, easing: 'cubic-bezier(.25,.1,.3,1)', fill: 'forwards' });
    if (two) { const [b0, f0] = [...el.children] as HTMLElement[], out = [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)', offset: .5 }, { transform: 'scaleX(0)' }], into = [{ transform: 'scaleX(0)' }, { transform: 'scaleX(0)', offset: .5 }, { transform: 'scaleX(1)' }], o = { duration: ms, fill: 'both' as const }; b0.animate(m.turn === 'up' ? out : into, o); f0.animate(m.turn === 'up' ? into : out, o); }
    this.#later(ms, () => el.remove());
  }
  /** 펼친 카드를 가운데로 모았다 다시 편다 */
  mix(prefix: string) {
    if (calm() || document.hidden) return; const all = [...document.querySelectorAll<HTMLElement>(`[data-spot^="${prefix}:"]`)], boxes = all.map(boxOf), xs = boxes.flatMap(b => b ? [b.x] : []); if (!xs.length) return; const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    all.forEach((el, i) => { const b = boxes[i]; if (b) el.animate([{ transform: 'none' }, { transform: `translateX(${x - b.x}px) rotate(${(i % 5 - 2) * 5}deg)`, offset: .45 }, { transform: 'none' }], { duration: 460, easing: 'ease-in-out' }); });
  }
  stop() { for (const t of this.#timers) clearTimeout(t); this.#timers.clear(); this.hidden.clear(); }
}
