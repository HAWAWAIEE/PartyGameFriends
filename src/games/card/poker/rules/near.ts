// 앞으로 카드가 더 나오면 어떤 족보가 될지 세어 본다. 내가 볼 수 있는 카드만 쓴다.
import type { Card, HandKind, NearKind } from '../contracts.ts';
import { DECK, describe, kindOf, rankOf, score } from './cards.ts';

const ORDER: HandKind[] = ['high', 'pair', 'twoPair', 'trips', 'straight', 'flush', 'full', 'quads', 'straightFlush', 'royal'];
const SIZE: Record<HandKind, number> = { high: 1, pair: 2, twoPair: 4, trips: 3, straight: 5, flush: 5, full: 5, quads: 4, straightFlush: 5, royal: 5 };
const WORTH = .02, FAR = 2, SHOW = 4, TRIES = 4000;      // 드물거나 두 장보다 더 필요한 것은 빼고, 가능성이 큰 순서로 네 개까지

const high = (c: Card[]) => c.reduce((a, b) => a + rankOf(b), 0);
type Hits = Map<HandKind, Card[][]>;
/** known을 들고 n장을 더 받았을 때의 결과. all이면 모든 경우를 세고, 아니면 늘 같은 순서의 난수로 어림한다 */
function deal(known: Card[], out: readonly Card[], n: number, all: boolean): { hits: Hits; total: number } {
  const hits: Hits = new Map(), seen = new Set([...known, ...out]), rest = DECK.filter(c => !seen.has(c)); let total = 0;
  const take = (cards: Card[]) => { total++; const k = kindOf(score(cards)), list = hits.get(k); if (list) list.push(cards); else hits.set(k, [cards]); };
  const walk = (from: number, left: number, cards: Card[]) => { if (!left) return take(cards); for (let i = from; i <= rest.length - left; i++) walk(i + 1, left - 1, [...cards, rest[i]]); };
  if (all) walk(0, n, known);
  else {
    let s = 12345; const r = () => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x80000000;
    for (let i = 0; i < TRIES; i++) { const d = rest; for (let j = 0; j < n; j++) { const k = j + Math.floor(r() * (d.length - j)); [d[j], d[k]] = [d[k], d[j]]; } take([...known, ...d.slice(0, n)]); }
  }
  return { hits, total };
}
/** 그 족보가 될 때 가장 자주 쓰이는, 이미 갖고 있는 카드. 비슷하게 자주면 높은 카드 */
function base(hits: Card[][], known: Card[]): Card[] {
  const seen = new Map<string, { cards: Card[]; n: number }>(), step = Math.max(1, Math.floor(hits.length / (hits[0].length === 5 ? 400 : 150)));
  for (let i = 0; i < hits.length; i += step) {
    const made = describe(hits[i]).madeOf, cards = known.filter(c => made.includes(c)); if (!cards.length) continue;
    const key = cards.join(), x = seen.get(key); if (x) x.n++; else seen.set(key, { cards, n: 1 });
  }
  const all = [...seen.values()], most = Math.max(0, ...all.map(x => x.n));
  return all.filter(x => x.n > most * .5).sort((a, b) => b.cards.length - a.cards.length || high(b.cards) - high(a.cards))[0]?.cards ?? [];
}
const chosen = (now: HandKind, all: NearKind[]) => all.filter(x => ORDER.indexOf(x.kind) > ORDER.indexOf(now) && x.chance >= WORTH && x.need <= FAR && x.have.length).sort((a, b) => b.chance - a.chance).slice(0, SHOW);
const row = (kind: HandKind, hits: Card[][], total: number, known: Card[]): NearKind => { const have = base(hits, known); return { kind, chance: hits.length / total, have, need: SIZE[kind] - have.length }; };

const memo = new Map<string, NearKind[]>();
function remember(key: string, make: () => NearKind[]): NearKind[] {
  let x = memo.get(key); if (!x) { x = make(); if (memo.size > 40) memo.clear(); memo.set(key, x); } return x;
}
/** 홀덤: 남은 공용 카드가 다 열렸을 때 */
export const nearHoldem = (hole: Card[], board: Card[]): NearKind[] => board.length >= 5 ? [] : remember([...hole, '|', ...board].join(), () => {
  const known = [...hole, ...board], { hits, total } = deal(known, [], 5 - board.length, board.length > 0);   // 첫 두 장일 때는 200만 가지라 어림한다
  return chosen(describe(known).kind, [...hits].map(([k, h]) => row(k, h, total, known)));
});
/** 드로우: 족보마다 가장 잘 될 카드를 남기고 바꿨을 때 */
export const nearDraw = (hand: Card[], max: number): NearKind[] => remember(hand.join() + max, () => {
  const ways = new Map<HandKind, { hits: Card[][]; total: number; keep: Card[] }[]>();
  for (let m = 1; m < 32; m++) {
    const keep = hand.filter((_, i) => !(m >> i & 1)), n = 5 - keep.length; if (n > max) continue;
    const { hits, total } = deal(keep, hand, n, n < 3);
    for (const [k, h] of hits) ways.set(k, [...ways.get(k) ?? [], { hits: h, total, keep }]);
  }
  return chosen(describe(hand).kind, [...ways].map(([k, all]) => {
    const p = (x: typeof all[number]) => x.hits.length / x.total, most = Math.max(...all.map(p));
    const b = all.filter(x => p(x) > most * .8).sort((x, y) => high(y.keep) - high(x.keep))[0]; return row(k, b.hits, b.total, b.keep); // 비슷하면 높은 카드를 남긴다
  }));
});
