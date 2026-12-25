// 화면에 보이는 것만 보고 낼 카드를 고른다
import type { Random } from '../../../core/contracts/index.ts';
import { after, isJoker } from '../common/index.ts';
import type { Action, Brain, Card, OneCardView, Seat, Suit } from './contracts.ts';
import { attackOf } from './round.ts';

const mostSuit = (hand: Card[], random: Random): Suit => { const n = (s: Suit) => hand.filter(c => c[1] === s && !isJoker(c)).length; return (['s', 'h', 'd', 'c'] as Suit[]).sort((a, b) => n(b) - n(a) || random() - .5)[0]; };
export function decide(brain: Brain, me: Seat, v: OneCardView, random: Random): Action {
  const can = v.playable; if (!can.length) return { type: 'draw' };
  const play = (c: Card): Action => c[0] === '7' ? { type: 'play', card: c, suit: random() < brain.wits ? mostSuit(v.hand.filter(x => x !== c), random) : c[1] as Suit } : { type: 'play', card: c };
  const alive = v.seats.flatMap((s, i) => s && s.count > 0 && s.place === null && !s.bust ? [i] : []), next = v.seats[after(alive, me, v.dir)]!.count, close = next <= 2, rest = (c: Card) => v.hand.filter(x => x !== c);
  /** 이어 낼 때: 평범한 숫자는 다 내고, 특별한 카드는 끝낼 수 있거나 다음 사람이 끝나 갈 때만 몰아 쓴다. 많이 남은 무늬를 맨 위에 둔다 */
  if (v.more) {
    const left = v.hand.filter(c => !can.includes(c)), n = (c: Card) => left.filter(x => x[1] === c[1]).length, rank = can[0][0];
    return left.length && '7JQKA2'.includes(rank) && !(attackOf(can[0]) && close) ? { type: 'stop' } : play([...can].sort((a, b) => n(a) - n(b))[0]);
  }
  if (random() > brain.wits) return play(can[Math.floor(random() * can.length)]);
  /** 클수록 지금 내고 싶다. 공격과 조커는 다음 사람이 끝나 갈 때까지 아낀다 */
  const want = (c: Card): number => {
    if (v.hand.length === 1) return 100; const left = rest(c), follow = left.filter(x => isJoker(x) || x[1] === c[1] || x[0] === c[0]).length;
    let x = follow; if (v.debt) return 10 - attackOf(c) + (close ? attackOf(c) * 2 : 0);
    if (attackOf(c)) x += close ? 6 + attackOf(c) : -attackOf(c); if (c[0] === 'J' || c[0] === 'Q') x += close ? 5 : 0; if (c[0] === 'K') x += follow ? 3 : -2; if (c[0] === '7') x -= left.length > 2 ? 2 : -1;
    return x;
  };
  return play([...can].sort((a, b) => want(b) - want(a) || random() - .5)[0]);
}
