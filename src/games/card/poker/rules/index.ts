// rules의 공개 진입점. 종목이 달라도 같은 Hand로 보인다.
import type { Game, HandSnapshot, Random, PokerEvent } from '../contracts.ts';
import { DrawHand } from './draw.ts';
import { HoldemHand } from './holdem.ts';
import type { Hand, StartOptions } from './hand.ts';

export { IllegalAction, type Hand, type PublicHand } from './hand.ts';
export { DECK, RANKS, SUITS, describe, rankOf, score, shuffled } from './cards.ts';

export { nearDraw, nearHoldem } from './near.ts';

export const startHand = (game: Game, o: StartOptions): { hand: Hand; events: PokerEvent[] } =>
  game === 'draw' ? DrawHand.start(o) : HoldemHand.start(o);
export const resumeHand = (saved: HandSnapshot, random: Random): Hand =>
  saved.game === 'draw' ? DrawHand.resume(saved) : HoldemHand.resume(saved, random);
