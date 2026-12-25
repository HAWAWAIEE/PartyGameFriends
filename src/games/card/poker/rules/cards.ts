import { evaluate, getCardCode } from '@pokertools/evaluator';
import { DECK, RANKS, SUITS, rankOf, shuffled } from '../../common/index.ts';
import type { Card, HandKind } from '../contracts.ts';

export { DECK, RANKS, SUITS, rankOf, shuffled };
const CODE = new Map(DECK.map(c => [c, getCardCode(c)]));

/** 5~7장의 세기. 1(로열)에서 7462까지, 낮을수록 강하다 */
export const score = (cards: readonly Card[]): number => evaluate(cards.map(c => CODE.get(c)!));

const NAMES: [limit: number, name: string, kind: HandKind][] = [
  [1, '로열 플러시', 'royal'], [10, '스트레이트 플러시', 'straightFlush'], [166, '포카드', 'quads'], [322, '풀하우스', 'full'], [1599, '플러시', 'flush'],
  [1609, '스트레이트', 'straight'], [2467, '트리플', 'trips'], [3325, '투페어', 'twoPair'], [6185, '원페어', 'pair'], [7462, '하이카드', 'high'],
];
const nameOf = (s: number) => NAMES.find(([limit]) => s <= limit)!;
export const kindOf = (s: number): HandKind => nameOf(s)[2];
const LABEL: Record<string, string> = { T: '10' };
const label = (r: number) => LABEL[RANKS[r]] ?? RANKS[r];

/** 지금 든 카드로 만들어진 족보와, 그 족보를 이루는 카드들. 2장(홀덤 첫 카드)부터 7장까지 받는다 */
export function describe(cards: readonly Card[]): { name: string; kind: HandKind; madeOf: Card[] } {
  if (cards.length < 5) {
    const same = cards.filter(c => cards.some(d => d !== c && d[0] === c[0]));
    if (same.length) return { name: `${label(rankOf(same[0]))} 원페어`, kind: 'pair', madeOf: same };
    const top = [...cards].sort((a, b) => rankOf(b) - rankOf(a))[0];
    return { name: `${label(rankOf(top))} 하이`, kind: 'high', madeOf: top ? [top] : [] };
  }
  const best = bestFive(cards), [, name, kind] = nameOf(best.score);
  const count = (c: Card) => best.cards.filter(d => d[0] === c[0]).length;
  const groups = best.cards.filter(c => count(c) > 1).sort((a, b) => count(b) - count(a) || rankOf(b) - rankOf(a));
  const top = [...best.cards].sort((a, b) => rankOf(b) - rankOf(a))[0];
  switch (kind) {
    case 'high': return { name: `${label(rankOf(top))} 하이`, kind, madeOf: [top] };
    case 'pair': case 'trips': case 'quads': return { name: `${label(rankOf(groups[0]))} ${name}`, kind, madeOf: groups };
    case 'twoPair': return { name: `${label(rankOf(groups[0]))}, ${label(rankOf(groups[2]))} ${name}`, kind, madeOf: groups };
    default: return { name, kind, madeOf: best.cards };
  }
}
function bestFive(cards: readonly Card[]): { score: number; cards: Card[] } {
  if (cards.length === 5) return { score: score(cards), cards: [...cards] };
  let best = { score: Infinity, cards: [] as Card[] };
  for (let i = 0; i < cards.length; i++) {
    const r = bestFive(cards.filter((_, k) => k !== i));
    if (r.score < best.score) best = r;
  }
  return best;
}
