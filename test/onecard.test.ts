// 원카드에서 한 장 낸 뒤 같은 숫자를 이어서 내는 규칙
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IllegalAction } from '../src/core/contracts/index.ts';
import { onecard } from '../src/games/card/onecard/logic.ts';
import { policy } from '../src/games/card/onecard/policy.ts';
import { OneCardRound } from '../src/games/card/onecard/round.ts';
import { seeded } from './oracle.ts';

/** 손과 더미를 정해 둔 판. 0번 차례 */
function deal(hands: string[][], top: string, o: { many?: boolean; debt?: number } = {}) {
  const { round } = OneCardRound.start(hands.map((_, i) => i), 0, { ...policy.settings, hand: 5, bust: 20, finish: 'first', many: o.many ?? true, shield: true }, seeded(1)), s = round.save() as Record<string, any>;
  return OneCardRound.resume({ ...s, hands: hands.map((cards, seat) => ({ seat, cards })), pile: [top], suit: top[1], debt: o.debt ?? 0 }, seeded(1));
}
const rest = ['4h', '6d', '8c'], lay = (r: OneCardRound, ...cards: string[]) => { for (const card of cards) r.act(0, { type: 'play', card }); return r; }, seat = (r: OneCardRound) => r.turn()!.seats[0];

test('같은 숫자가 남아 있으면 차례가 그대로이고, 더 낼지 넘길지 고른다', () => {
  const r = lay(deal([['9s', '9h', '9d', '4c', '5s'], rest], '5s'), '9s'); assert.equal(seat(r), 0); assert.deepEqual(r.playable(0), ['9h', '9d'], '무늬가 달라도 같은 숫자만'); assert.equal((r.turn() as { limitMs?: number }).limitMs, policy.more.limitMs); assert.deepEqual(r.giveUp(), { type: 'stop' }, '시간이 다 되면 먹지 않고 넘어간다');
  const was = JSON.stringify(r.save()); for (const a of [{ type: 'draw' }, { type: 'play', card: '5s' }, { type: 'shout' }] as const) assert.throws(() => r.act(0, a), IllegalAction); assert.equal(JSON.stringify(r.save()), was);
  r.act(0, { type: 'stop' }); assert.equal(seat(r), 1); assert.equal(r.countOf(0), 4); assert.equal(r.table.suit, 's'); assert.throws(() => r.act(1, { type: 'stop' }), IllegalAction, '내지 않고 넘길 수는 없다');
  const all = lay(deal([['9s', '9h', '9d', '4c'], rest], '5s'), '9s', '9d', '9h'); assert.equal(seat(all), 1, '다 내면 저절로 넘어간다'); assert.equal(all.table.suit, 'h'); assert.equal(all.table.alone, 0);
  assert.equal(lay(deal([['9s', '9h'], rest], '5s'), '9s', '9h').placeOf(0), 1); assert.equal(seat(lay(deal([['9s', '9h', '4c'], rest], '5s', { many: false }), '9s')), 1, '설정을 끄면 한 장 내고 넘어간다'); assert.equal(seat(lay(deal([['X1', 'X2', '4c'], rest], '5s'), 'X1')), 1, '조커는 한 장씩');
});
test('특별한 카드를 이어 내면', () => {
  const h = rest; assert.equal(lay(deal([['2s', '2h', '4c'], h, h], '5s'), '2s', '2h').table.debt, 4); assert.equal(lay(deal([['As', 'Ah', '4c'], h, h], '2s', { debt: 2 }), 'As', 'Ah').table.debt, 10, '2 + 5 + 3');
  const after = (n: number, ...cards: string[]) => lay(deal([[...cards, '4c', '5d'], ...Array.from({ length: n - 1 }, () => h)], '5s'), ...cards);
  assert.equal(seat(after(5, 'Js')), 2); assert.equal(seat(after(5, 'Js', 'Jh')), 3, 'J 두 장이면 두 명'); assert.equal(seat(after(2, 'Js', 'Jh')), 0, '모두 건너뛰면 다시 나'); assert.equal(seat(after(3, 'Js', 'Jh', 'Jd')), 0);
  assert.equal(after(4, 'Qs', 'Qh').table.dir, 1, 'Q 두 장이면 제자리'); assert.equal(seat(after(4, 'Qs', 'Qh', 'Qd')), 3); const k = after(4, 'Ks', 'Kh'); assert.equal(seat(k), 0); assert.equal(k.table.more, false, 'K는 한 번 더'); assert.equal(lay(deal([['3s', '3h', '4c'], h], '2s', { debt: 2 }), '3s', '3h').table.debt, 0);
});
test('AI도 이어서 내고, 판은 끝난다', () => {
  let runs = 0, stops = 0; for (let g = 0; g < 150; g++) {
    const random = seeded(g + 1), n = 2 + g % 7, set = { ...policy.settings, hand: 5 as const, bust: 20 as const, finish: g % 2 ? 'last' as const : 'first' as const }, { round } = OneCardRound.start(Array.from({ length: n }, (_, i) => i), 0, set, random), brains = onecard.brains(Array.from({ length: n }, () => 'high' as const), random); let k = 0;
    while (!round.over) { assert.ok(k++ < 3000, '끝나지 않는다'); const seat = round.turn()!.seats[0], view = onecard.view({ table: onecard.open(), round, seats: Array.from({ length: n }, (_, i) => ({ seat: i })), me: { seat, id: 'x' }, settings: set } as never), a = onecard.decide!(brains[seat], { me: seat, settings: set } as never, view, random); if (view.more) a.type === 'stop' ? stops++ : runs++; round.act(seat, a); }
  }
  assert.ok(runs > 100 && stops > 30, `${runs} ${stops}`);
});
