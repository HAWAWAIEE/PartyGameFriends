// 앱의 규칙 코드와 따로 짠 정답지. 족보 계산과 팟 분배를 다른 방법으로 다시 한다.
import type { Card, PokerEvent, Seat } from '../src/games/card/poker/contracts.ts';

const R = '23456789TJQKA';
/** 5장의 세기를 비교 가능한 배열로. 클수록 강하다 */
function five(h: Card[]): number[] {
  const r = h.map(c => R.indexOf(c[0])).sort((a, b) => b - a), flush = h.every(c => c[1] === h[0][1]);
  const cnt = new Map<number, number>(); for (const x of r) cnt.set(x, (cnt.get(x) ?? 0) + 1);
  const g = [...cnt].sort((a, b) => b[1] - a[1] || b[0] - a[0]), n = g.map(x => x[1]).join(''), k = g.map(x => x[0]);
  const st = n !== '11111' ? -1 : r[0] - r[4] === 4 ? r[0] : r[0] === 12 && r[1] === 3 ? 3 : -1;
  const cat = st >= 0 && flush ? 8 : n === '41' ? 7 : n === '32' ? 6 : flush ? 5 : st >= 0 ? 4 : n === '311' ? 3 : n === '221' ? 2 : n === '2111' ? 1 : 0;
  return [cat, ...(st >= 0 ? [st] : k)];
}
export const compare = (a: number[], b: number[]) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0); return 0; };
export function strength(cards: Card[]): number[] {
  if (cards.length === 5) return five(cards);
  return cards.map((_, i) => strength(cards.filter((_, k) => k !== i))).reduce((a, b) => compare(a, b) >= 0 ? a : b);
}
/** 이벤트에 적힌 낸 돈만 보고, 칩을 한 개씩 층으로 쌓아 나눈다. 남는 칩의 순서는 정하지 않는다(소수로 둔다) */
export function settle(events: PokerEvent[], start: Map<Seat, number>, cards: Map<Seat, Card[]>, board: Card[]): Map<Seat, number> {
  const inn = new Map([...start.keys()].map(s => [s, 0])), folded = new Set<Seat>();
  for (const e of events) {
    if (e.type === 'blind' || e.type === 'acted') inn.set(e.seat, inn.get(e.seat)! + e.put);
    if (e.type === 'refund') inn.set(e.seat, inn.get(e.seat)! - e.amount);
    if (e.type === 'acted' && e.move === 'fold') folded.add(e.seat);
  }
  const live = [...start.keys()].filter(s => !folded.has(s)), end = new Map([...start].map(([s, v]) => [s, v - inn.get(s)!]));
  const power = new Map(live.length > 1 ? live.map(s => [s, strength([...cards.get(s)!, ...board])]) : []);
  let last: Seat[] = live;
  for (let level = 1; level <= Math.max(...inn.values()); level++) {
    const pot = [...inn.values()].filter(v => v >= level).length, can = live.filter(s => inn.get(s)! >= level);
    if (can.length) last = can.length === 1 ? can : can.filter(s => can.every(o => compare(power.get(s)!, power.get(o)!) >= 0));
    for (const s of last) end.set(s, end.get(s)! + pot / last.length);
  }
  return end;
}
export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
