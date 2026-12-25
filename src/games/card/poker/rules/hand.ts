import type { Action, Card, Game, HandSnapshot, LegalActions, Random, PokerEvent, Seat, Street } from '../contracts.ts';

/** 모두가 봐도 되는 것 */
export interface PublicHand {
  street: Street; board: Card[]; pot: number; turn: Seat | null; over: boolean;
  /** 이번 판에 카드를 받은 자리만 들어 있다 */
  players: Map<Seat, { stack: number; bet: number; status: 'active' | 'folded' | 'allIn'; cardCount: number; drawn: number | null; shown: Card[] | null; won: number }>;
}
/** 두 종목이 바깥에서 똑같이 보이게 하는 진입점 */
export interface Hand {
  readonly game: Game;
  public(): PublicHand;
  cardsOf(seat: Seat): Card[];
  legal(): LegalActions | null;
  /** 규칙에 어긋나면 IllegalAction을 던지고 아무것도 바꾸지 않는다 */
  act(seat: Seat, action: Action): PokerEvent[];
  save(): HandSnapshot;
}
export interface StartOptions {
  seats: { seat: Seat; stack: number }[]; button: Seat; blinds: { small: number; big: number };
  maxDiscard: number; showLosers: boolean; random: Random;
}
export { IllegalAction } from '../../../../core/contracts/index.ts';
