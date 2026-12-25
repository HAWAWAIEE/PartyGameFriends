// 몬테카를로 승률 + 팟 오즈 + 시작 손패 순위. 사람과 똑같은 화면(PlayerView)만 보고 정한다.
import type { Action, Brain, PlayerView, Random } from '../contracts.ts';
import { chooseDiscard, drawEquity, holdemEquity, startingPct } from './strength.ts';

const gauss = (random: Random) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const isRaise = (e: PlayerView['log'][number]) => e.type === 'acted' && (e.move === 'bet' || e.move === 'raise');
const clamp = (x: number) => Math.min(1, Math.max(0, x));

export function decide(brain: Brain, view: PlayerView, random: Random): Action {
  const L = view.legal, me = view.me;
  if (!L || !me) throw new Error('not the bot\'s turn');
  const p = { ...brain.skill, ...brain.style }, mine = view.seats[me.seat]!;
  if (L.discard !== null) {
    const cards = chooseDiscard(me.cards, 1 - p.noise * 3 - p.mistake, random).slice(0, L.discard);
    return { type: 'discard', cards: cards.length === 3 && random() < p.bluff * .15 ? [] : cards }; // 가끔 완성된 척 안 바꾼다
  }

  const bb = view.blinds.big, first = view.street === 'preflop' || view.street === 'predraw', call = L.call, pot = view.pot;
  const currentBet = Math.max(first ? bb : 0, ...view.seats.map(s => s?.bet ?? 0));
  const inHand = view.seats.filter(s => s && s.cardCount && s.status !== 'folded' && s.status !== 'waiting').map(s => s!);
  const opponents = inHand.filter(s => s.seat !== me.seat);
  const raisesBy = (seat: number) => view.log.filter(e => isRaise(e) && 'seat' in e && e.seat === seat).length;
  const raises = view.log.filter(e => isRaise(e) && 'street' in e && e.street === view.street).length;
  const n = view.seats.length, order = inHand.filter(s => s.status === 'active').map(s => (s.seat - view.button! - 1 + n) % n).sort((a, b) => a - b);
  const position = order.length > 1 ? order.indexOf((me.seat - view.button! - 1 + n) % n) / (order.length - 1) : 1; // 0 = 첫 순서, 1 = 마지막

  const stay = (): Action => call > 0 ? { type: 'call' } : { type: 'check' };
  const pass = (): Action => call > 0 ? { type: 'fold' } : { type: 'check' };
  const raise = (to: number): Action => {
    if (!L.raise) return stay();
    to = Math.max(Math.round(to), L.raise.min);
    return { type: 'raiseTo', amount: to > L.raise.max * .8 ? L.raise.max : to };
  };
  if (random() < p.mistake) return random() < .75 || call === 0 ? (call > mine.stack * .4 ? pass() : stay()) : pass();

  if (first) {
    const hand = clamp(startingPct(me.cards) + gauss(random) * p.noise * .5);
    const range = p.loose * (1 + p.position * (position - .5) * 1.1), price = call / bb;
    if (raises === 0) {
      if (hand < range) return random() < .25 + p.aggr * .75 ? raise(currentBet + bb * (1.4 + p.size)) : stay();
      return call <= bb * .5 && hand < range * 1.6 ? stay() : pass();
    }
    const respect = p.read * .5 + p.odds * .3; // 레이즈를 얼마나 존중하나
    const cont = range * (1 - respect * Math.min(1, price / 12)) * (raises > 1 ? 1 - respect * .65 : 1);
    if (hand < cont * .22) return raise(currentBet * (2.2 + p.size));
    if (random() < p.bluff * .25 && hand < cont * 1.3 && raises === 1) return raise(currentBet * 3);
    return hand < cont * (price > 25 ? .3 : 1) ? stay() : pass();
  }

  const widths = opponents.map(o => 1 - p.read * Math.min(.85, .45 + .17 * raisesBy(o.seat)));
  const raw = view.game === 'draw' ? drawEquity(me.cards, opponents, widths, p.read, random) : holdemEquity(me.cards, view.board, widths, random);
  const eq = clamp(raw + gauss(random) * p.noise);
  const fair = 1 / (opponents.length + 1), need = call / (pot + call);
  const threshold = need * p.odds + (1 - p.odds) * need * .45 + (call > 0 ? p.read * .04 : 0);
  const strong = fair + (1 - fair) * (.42 - p.aggr * .22) + (call > 0 ? .14 + .1 * raises : 0);
  const bet = pot * p.size * (.8 + random() * .4);
  if (eq > strong && random() < .45 + p.aggr * .55) return raise(currentBet + call + bet);
  const bluffOk = opponents.length <= 2 && raises <= 1 && mine.stack > pot * .5;
  if (bluffOk && eq < strong && random() < p.bluff * (call > 0 ? .35 : 1) * (1 + p.position * (position - .5))) return raise(currentBet + call + bet);
  return call === 0 || eq > threshold ? stay() : pass();
}
