// 사람마다 다른 화면을 만든다. 전체에서 비밀을 지우지 않고, 보여도 되는 것만 골라 담는다.
import type { Seat, Seen } from '../../../core/contracts/index.ts';
import type { Card, NearKind, PokerSeat, PokerView } from './contracts.ts';
import type { PokerKinds } from './logic.ts';
import { policy } from './policy.ts';
import { describe, nearDraw, nearHoldem, type Hand } from './rules/index.ts';

const places = (cards: Card[] | null | undefined, made: Card[] | undefined) => (cards ?? []).flatMap((c, i) => made?.includes(c) ? [i] : []);
/** 아직 카드가 더 나올 때만. 접었거나 판이 끝났으면 비운다 */
function nearOf(hand: Hand, playing: boolean, me: Seat): NearKind[] {
  const pub = hand.public(); if (!playing || (pub.players.get(me)?.status ?? 'folded') === 'folded') return [];
  if (hand.game === 'holdem') return nearHoldem(hand.cardsOf(me), pub.board);
  return pub.players.get(me)!.drawn === null && pub.street !== 'postdraw' ? nearDraw(hand.cardsOf(me), policy.table.maxDiscard) : [];
}
export const netOf = (t: PokerKinds['table'], id: string) => { const p = t.players[id]; return p ? p.cashedOut + p.stack - p.boughtIn : 0; };

export function viewFor({ table, round, settings, seats, playing, me: { id, seat: me }, person }: Seen<PokerKinds>): PokerView {
  const hand = round?.hand ?? null, pub = hand?.public() ?? null, mine = me === null || !hand ? [] : hand.cardsOf(me), made = mine.length ? describe([...mine, ...pub!.board]) : null;
  return {
    game: hand?.game ?? settings.variant, blinds: { small: settings.small, big: settings.big },
    street: pub?.street ?? 'showdown', board: pub?.board ?? [], pot: pub?.pot ?? 0, button: table.button,
    seats: seats.map((who, seat): PokerSeat | null => {
      if (!who) return null;
      const p = pub?.players.get(seat), open = p?.shown ?? null, made = open ? describe([...open, ...pub!.board]) : null;
      return {
        stack: p ? p.stack : table.players[who.id].stack, bet: p?.bet ?? 0, status: p?.status ?? 'waiting', cardCount: p?.cardCount ?? 0, drawn: p?.drawn ?? null,
        cards: open, rank: made?.name ?? null, won: p?.won ?? 0, madeOf: places(open, made?.madeOf), boardMadeOf: places(pub?.board, made?.madeOf),
      };
    }),
    me: me === null ? null : {
      cards: mine, rank: made?.name ?? null, kind: made?.kind ?? null, near: person && hand ? nearOf(hand, playing, me) : [],
      madeOf: places(mine, made?.madeOf), boardMadeOf: places(pub?.board, made?.madeOf),
    },
    legal: pub && pub.turn !== null && pub.turn === me ? hand!.legal() : null, net: netOf(table, id),
  };
}
