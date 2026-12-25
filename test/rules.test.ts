import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describe, resumeHand, score, startHand, IllegalAction, DECK, nearDraw, nearHoldem, shuffled, type Hand } from '../src/games/card/poker/rules/index.ts';
import type { Action, Card, Game, PokerEvent, Seat } from '../src/games/card/poker/contracts.ts';
import { compare, seeded, settle, strength } from './oracle.ts';

const rules = { blinds: { small: 5, big: 10 }, maxDiscard: 3, showLosers: true };

function randomAction(h: Hand, r: () => number): Action {
  const L = h.legal()!;
  if (L.discard !== null) return { type: 'discard', cards: [0, 1, 2, 3, 4].sort(() => r() - .5).slice(0, Math.floor(r() * (L.discard + 1))) };
  const x = r();
  if (L.raise && x < .35) { const { min, max } = L.raise; return { type: 'raiseTo', amount: r() < .4 ? max : r() < .5 ? min : min + Math.floor(r() * (max - min + 1)) }; }
  if (x > .85) return { type: 'fold' };
  return L.check ? { type: 'check' } : { type: 'call' };
}

for (const game of ['holdem', 'draw'] as Game[]) test(`${game}: 무작위 4,000판의 정산이 따로 짠 정답지와 같다`, () => {
  let odd = 0, side = 0, split = 0, reopened = 0;
  for (let g = 0; g < 4000; g++) {
    const r = seeded(g + 1), n = 2 + Math.floor(r() * 7), used = [0, 1, 2, 3, 4, 5, 6, 7].sort(() => r() - .5).slice(0, n);
    const start = new Map<Seat, number>(used.map(s => [s, r() < .3 ? 1 + Math.floor(r() * 40) : 20 + Math.floor(r() * 600)]));
    const button = used[Math.floor(r() * n)];
    let { hand, events } = startHand(game, { ...rules, seats: used.map(seat => ({ seat, stack: start.get(seat)! })), button, random: r });
    const all: PokerEvent[] = [...events]; let k = 0;
    while (!hand.public().over) {
      assert.ok(k++ < 400, '끝나지 않는 판');
      if (r() < .2) { hand = resumeHand(JSON.parse(JSON.stringify(hand.save())), r); reopened++; } // 저장했다 되살려도 같은 판
      const seat = hand.public().turn!;
      const other = used.find(s => s !== seat)!;
      assert.throws(() => hand.act(other, { type: 'fold' }), IllegalAction);
      all.push(...hand.act(seat, randomAction(hand, r)));
    }
    const p = hand.public(), sum = [...p.players.values()].reduce((t, x) => t + x.stack, 0);
    const dealt = [...used.flatMap(s => hand.cardsOf(s)), ...p.board]; assert.equal(new Set(dealt).size, dealt.length, '같은 카드가 두 장'); assert.ok(dealt.every(c => DECK.includes(c)));
    assert.equal(sum, [...start.values()].reduce((a, b) => a + b), '칩 총합');
    const want = settle(all, start, new Map(used.map(s => [s, hand.cardsOf(s)])), p.board);
    const gap = Math.max(...used.map(s => Math.abs(want.get(s)! - p.players.get(s)!.stack)));
    // 나누어떨어지지 않는 칩만 다를 수 있다. 팟이 여럿이면 팟마다 한 칩 미만씩
    assert.ok(gap < 5, `판 ${g}: ${gap}`);
    if (gap > 1e-6) odd++;
    const wins = all.filter(e => e.type === 'potWon'); if (wins.length > 1) split++;
    if ([...p.players.values()].filter(x => x.status === 'allIn').length > 1) side++;
    assert.equal(wins.reduce((t, e) => t + (e.type === 'potWon' ? e.amount : 0), 0), p.pot);
  }
  console.log(game, { '나머지 칩이 있던 판': odd, '올인 2명 이상': side, '여럿이 나눠 가진 판': split, '저장 후 복구': reopened });
  assert.ok(side > 300 && split > 100);
});

test('족보의 순서가 정답지와 같다', () => {
  const r = seeded(7);
  for (let i = 0; i < 20000; i++) {
    const d = shuffled(r), n = 5 + (i % 3), a = d.slice(0, n), b = d.slice(10, 10 + n);
    assert.equal(Math.sign(score(b) - score(a)), Math.sign(compare(strength(a), strength(b))));
  }
});
test('족보 이름과 이루는 카드', () => {
  const is = (h: string, name: string, made: string) => { const x = describe(h.split(' ')); assert.equal(x.name, name); assert.deepEqual([...x.madeOf].sort(), made ? made.split(' ').sort() : []); };
  is('As Kd', 'A 하이', 'As'); is('2s 9d Jh 4c Kc', 'K 하이', 'Kc'); is('2s 9d', '9 하이', '9d'); is('Ts Td', '10 원페어', 'Ts Td'); is('Qs Qd Qh 4c Kc', 'Q 트리플', 'Qs Qd Qh');
  is('Jd 2c 2h Js 9s', 'J, 2 투페어', 'Jd Js 2c 2h'); is('As 2d 3c 4h 5s Kd Kc', '스트레이트', 'As 2d 3c 4h 5s');
  is('Ks Kd Kh 4c 4d 3h 2s', '풀하우스', 'Ks Kd Kh 4d 4c'); is('Ts Js Qs Ks As', '로열 플러시', 'Ts Js Qs Ks As');
  is('9s 9d 9h 9c 2s 3d 4h', '9 포카드', '9s 9d 9h 9c');
});

test('둘이 칠 때는 버튼이 스몰블라인드이고 먼저 행동한다', () => {
  for (const game of ['holdem', 'draw'] as Game[]) {
    const { hand, events } = startHand(game, { ...rules, seats: [{ seat: 1, stack: 1000 }, { seat: 4, stack: 1000 }], button: 4, random: seeded(3) });
    assert.deepEqual(events.slice(0, 2), [{ type: 'blind', seat: 4, put: 5 }, { type: 'blind', seat: 1, put: 10 }]);
    assert.equal(hand.public().turn, 4);
  }
});
test('첫 팟은 블라인드의 합이다', () => {
  for (const game of ['holdem', 'draw'] as Game[]) {
    const { hand } = startHand(game, { ...rules, seats: [0, 1, 2, 3, 4, 5].map(seat => ({ seat, stack: 1000 })), button: 0, random: seeded(3) });
    assert.equal(hand.public().pot, 15); assert.equal(hand.public().turn, 3);
    assert.deepEqual(hand.legal(), { check: false, call: 10, raise: { min: 20, max: 1000 }, discard: null });
  }
});
test('모자란 올인은 이미 행동한 사람의 재레이즈 권리를 되살리지 않는다', () => {
  for (const game of ['holdem', 'draw'] as Game[]) {
    // 자리 3이 100으로 올리고, 자리 4가 130 올인(정식 레이즈에 60 모자람). 자리 3에게 돌아오면 콜만 된다
    const stacks = [1000, 1000, 1000, 1000, 130, 1000];
    const { hand } = startHand(game, { ...rules, seats: stacks.map((stack, seat) => ({ seat, stack })), button: 0, random: seeded(5) });
    hand.act(3, { type: 'raiseTo', amount: 100 }); hand.act(4, { type: 'raiseTo', amount: 130 });
    for (const s of [5, 0, 1, 2]) hand.act(s, { type: 'fold' });
    assert.equal(hand.public().turn, 3);
    assert.deepEqual(hand.legal(), { check: false, call: 30, raise: null, discard: null });
  }
});
test('드로우는 6명이 3장씩 바꿔도 카드가 겹치거나 모자라지 않는다', () => {
  for (let i = 0; i < 200; i++) {
    const { hand } = startHand('draw', { ...rules, seats: [0, 1, 2, 3, 4, 5].map(seat => ({ seat, stack: 1000 })), button: 0, random: seeded(i) });
    while (hand.public().street === 'predraw') { const L = hand.legal()!; hand.act(hand.public().turn!, L.check ? { type: 'check' } : { type: 'call' }); }
    while (hand.public().street === 'draw') hand.act(hand.public().turn!, { type: 'discard', cards: [0, 2, 4] });
    const seen: Card[] = [0, 1, 2, 3, 4, 5].flatMap(s => hand.cardsOf(s));
    assert.equal(new Set(seen).size, 30); assert.ok(seen.every(c => DECK.includes(c)));
  }
});
test('빈자리가 있어도 스몰블라인드와 빅블라인드가 모두 나온다', () => {
  for (const game of ['holdem', 'draw'] as Game[]) {
    const { events } = startHand(game, { ...rules, seats: [0, 2, 4, 5].map(seat => ({ seat, stack: 1000 })), button: 2, random: seeded(3) });
    assert.deepEqual(events.slice(0, 2), [{ type: 'blind', seat: 4, put: 5 }, { type: 'blind', seat: 5, put: 10 }]);
  }
});

test('가까운 족보: 알려진 확률과 맞고, 이미 보이는 카드만 쓴다', () => {
  const at = (list: ReturnType<typeof nearDraw>, kind: string) => list.find(x => x.kind === kind), c = (s: string) => s.split(' ');
  const is = (x: number | undefined, p: number, off = 1e-9) => assert.ok(x !== undefined && Math.abs(x - p) <= off, `${x} / ${p}`);
  // 플러시까지 한 장: 턴에서는 남은 46장 중 9장, 플랍에서는 두 번의 기회
  is(at(nearHoldem(c('As 9s'), c('2s 7s Kd 4c')), 'flush')?.chance, 9 / 46); is(at(nearHoldem(c('As 9s'), c('2s 7s Kd')), 'flush')?.chance, 1 - (38 / 47) * (37 / 46));
  // 양쪽이 열린 스트레이트는 8장, 가운데가 빈 것은 4장
  is(at(nearHoldem(c('Jh Tc'), c('9d 8s 2c 2d')), 'straight')?.chance, 8 / 46); is(at(nearHoldem(c('Jh Tc'), c('9d 7s 2c 2d')), 'straight')?.chance, 4 / 46);
  is(at(nearDraw(c('As 9s 2s 7s Kd'), 3), 'flush')?.chance, 9 / 47); assert.deepEqual(at(nearDraw(c('As 9s 2s 7s Kd'), 3), 'flush'), { kind: 'flush', chance: 9 / 47, have: c('As 9s 2s 7s'), need: 1 });
  is(at(nearDraw(c('Kd Ks 4c 4h 9s'), 3), 'full')?.chance, 4 / 47); is(at(nearDraw(c('8h 8c Ad 5s 2c'), 3), 'trips')?.chance, .114, .012);
  is(at(nearHoldem(c('8h 8c'), []), 'trips')?.chance, .1183, .02); assert.deepEqual(nearHoldem(c('8h 8c'), c('2s 7s Kd 4c Jd')), []);
  const r = seeded(77);
  for (let i = 0; i < 150; i++) {
    const d = shuffled(r), n = [0, 3, 4][i % 3], hold = i % 2 === 0, known = hold ? d.slice(0, 2 + n) : d.slice(0, 5), list = hold ? nearHoldem(known.slice(0, 2), known.slice(2)) : nearDraw(known, 3);
    for (const x of list) { assert.ok(x.have.every(k => known.includes(k)) && x.need >= 1 && x.need <= 2 && x.chance > 0 && x.chance < 1); }
  }
});

test('드로우: 여덟 명이 세 장씩 바꿔도 카드가 모자라지 않고, 버린 카드는 자기에게 돌아오지 않는다', () => {
  for (let i = 0; i < 300; i++) {
    let { hand } = startHand('draw', { ...rules, seats: [0, 1, 2, 3, 4, 5, 6, 7].map(seat => ({ seat, stack: 1000 })), button: i % 8, random: seeded(i) });
    while (hand.public().street === 'predraw') hand.act(hand.public().turn!, hand.legal()!.check ? { type: 'check' } : { type: 'call' });
    while (hand.public().street === 'draw') {
      if (i % 2) hand = resumeHand(JSON.parse(JSON.stringify(hand.save())), Math.random);
      const seat = hand.public().turn!, old = hand.cardsOf(seat); hand.act(seat, { type: 'discard', cards: [0, 2, 4] }); const now = hand.cardsOf(seat);
      assert.equal(now.length, 5); assert.ok(![old[0], old[2], old[4]].some(c => now.includes(c)));
      const all = [0, 1, 2, 3, 4, 5, 6, 7].flatMap(s => hand.cardsOf(s)); assert.equal(new Set(all).size, 40);
    }
  }
});
