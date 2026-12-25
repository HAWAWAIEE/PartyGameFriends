// AI 실력대끼리 붙여 본다. 자리는 3대 3으로 번갈아 앉히고, 판마다 새 AI와 1,000칩으로 시작한다.
//   node scripts/match.ts <holdem 또는 draw> <실력대 A> <실력대 B> <판 수> [시드]
import type { Level } from '../src/core/contracts/index.ts';
import type { Game, PlayerView } from '../src/games/card/poker/contracts.ts';
import { brains, decide } from '../src/games/card/poker/bots/index.ts';
import { startHand } from '../src/games/card/poker/rules/index.ts';
import { policy } from '../src/games/card/poker/policy.ts';

const BLINDS = { small: 5, big: 10 };

function seeded(s: number) { return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function match(game: Game, a: Level, b: Level, hands: number, seed = 1) {
  const random = seeded(seed), won: number[] = [], stat = { [a]: { n: 0, vpip: 0 }, [b]: { n: 0, vpip: 0 } } as Record<string, { n: number; vpip: number }>;
  for (let g = 0; g < hands; g++) {
    const A = brains([a, a, a], random), B = brains([b, b, b], random), bots = [0, 1, 2, 3, 4, 5].map(i => (i + g) % 2 ? A[i >> 1] : B[i >> 1]);
    const { hand, events } = startHand(game, { seats: bots.map((_, seat) => ({ seat, stack: 1000 })), button: 0, blinds: BLINDS, maxDiscard: policy.table.maxDiscard, showLosers: true, random });
    const log = [...events], joined = new Set<number>();
    while (!hand.public().over) {
      const p = hand.public(), me = p.turn!;
      const view = { blinds: BLINDS, street: p.street, board: p.board, pot: p.pot, button: 0, game, log, legal: hand.legal(), me: { seat: me, cards: hand.cardsOf(me) },
        seats: bots.map((_, seat) => { const x = p.players.get(seat)!; return { seat, stack: x.stack, bet: x.bet, status: x.status, cardCount: x.cardCount, drawn: x.drawn }; }) } as unknown as PlayerView;
      const act = decide(bots[me], view, random);
      if ((p.street === 'preflop' || p.street === 'predraw') && (act.type === 'call' || act.type === 'raiseTo')) joined.add(me);
      log.push(...hand.act(me, act));
    }
    let net = 0; hand.public().players.forEach((x, seat) => { if ((seat + g) % 2) net += x.stack - 1000; const s = stat[(seat + g) % 2 ? a : b]; s.n++; if (joined.has(seat)) s.vpip++; });
    won.push(net / 3 / BLINDS.big);
  }
  const m = won.reduce((x, y) => x + y, 0) / won.length, sd = Math.sqrt(won.reduce((x, y) => x + (y - m) ** 2, 0) / won.length);
  return { game, a, b, hands, bbPer100: m * 100, plusMinus: 196 * sd / Math.sqrt(won.length), join: Object.fromEntries(Object.entries(stat).map(([k, s]) => [k, s.vpip / s.n])) };
}
if (import.meta.main) {
  const [game, a, b, hands, seed] = process.argv.slice(2), r = match(game as Game, a as Level, b as Level, +hands, +(seed ?? 1));
  console.log(`${r.game} ${r.a} 대 ${r.b}: ${r.a} ${r.bbPer100.toFixed(1)} bb/100 (±${r.plusMinus.toFixed(1)}), ${r.hands}판, 참여율 ${Object.entries(r.join).map(([k, v]) => `${k} ${(v * 100).toFixed(0)}%`).join(', ')}`);
}
