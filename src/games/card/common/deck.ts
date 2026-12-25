// 카드 게임이 함께 쓰는 카드. 숫자나 글자 하나와 무늬 하나로 적는다: 'As', 'Td'. 조커는 'X1'(흑백), 'X2'(컬러).
import type { Random } from '../../../core/contracts/index.ts';

export type Card = string;
export const RANKS = '23456789TJQKA', SUITS = 'shdc';
export const BLACK_JOKER = 'X1', COLOR_JOKER = 'X2';
export const DECK: readonly Card[] = [...RANKS].flatMap(r => [...SUITS].map(s => r + s));
export const rankOf = (c: Card) => RANKS.indexOf(c[0]);
export const isJoker = (c: Card) => c[0] === 'X';
export function shuffle<T>(a: T[], random: Random): T[] { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
export const shuffled = (random: Random): Card[] => shuffle([...DECK], random);
