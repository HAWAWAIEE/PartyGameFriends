// 카드 그림. 모양은 cards.css에 있다
import { isJoker, type Card } from './deck.ts';

export const SUIT: Record<string, [mark: string, name: string]> = { s: ['♠', '스페이드'], h: ['♥', '하트'], d: ['♦', '다이아'], c: ['♣', '클로버'] };
const rank = (c: Card) => c[0] === 'T' ? '10' : c[0];
export const cardLabel = (c: Card) => isJoker(c) ? (c === 'X2' ? '컬러 조커' : '조커') : `${SUIT[c[1]][1]} ${rank(c)}`;
/** 조커는 고깔 쓴 얼굴로 그린다 */
const JOKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 12.5 2 5.2l5 3.1L12 2l5 6.3 5-3.1-1.5 7.3z" fill="currentColor"/><circle cx="2.3" cy="4.7" r="1.4" fill="currentColor"/><circle cx="12" cy="2.2" r="1.4" fill="currentColor"/><circle cx="21.7" cy="4.7" r="1.4" fill="currentColor"/><path d="M5 13.5h14v2.2a7 7 0 0 1-14 0z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9.2 16v.4M14.8 16v.4M9.3 19.2q2.7 1.8 5.4 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
const face = (c: Card) => isJoker(c) ? JOKER : `<b>${rank(c)}</b><i>${SUIT[c[1]][0]}\uFE0E</i>`;
const kind = (c: Card) => isJoker(c) ? `joker ${c === 'X2' ? 'color' : ''}` : c[1];
/** more에는 data-spot 같은 속성을 넣는다 */
export const card = (c: Card, cls = '', more = '') => `<div class="card ${kind(c)} ${cls}" ${more} role="img" aria-label="${cardLabel(c)}">${face(c)}</div>`;
/** 누를 수 있는 카드. more에는 data-do 같은 속성을 넣는다 */
export const cardButton = (c: Card, more: string, cls = '', label = '') => `<button class="card ${kind(c)} ${cls}" ${more} aria-label="${cardLabel(c)}${label}">${face(c)}</button>`;
export const back = '<div class="card back"></div>', gap = '<div class="card gap"></div>';
/** 첫 화면의 부채꼴 */
export const fan = `<div class="fan" aria-hidden="true">${['Ts', 'Jh', 'X2', 'Kc', 'As'].map((c, i) => card(c).replace('class="', `style="transform:rotate(${(i - 2) * 13}deg)" class="`)).join('')}</div>`;
/** 많은 카드를 겹쳐 놓는다. 한 줄에 열 장까지, 넘으면 줄을 고르게 나눈다 */
export function spread(cards: string[], per = 10): string {
  const rows = Math.max(1, Math.ceil(cards.length / per)), n = Math.ceil(cards.length / rows);
  return `<div class="spread" style="--n:${n}">${Array.from({ length: rows }, (_, i) => `<div>${cards.slice(i * n, (i + 1) * n).join('')}</div>`).join('')}</div>`;
}
