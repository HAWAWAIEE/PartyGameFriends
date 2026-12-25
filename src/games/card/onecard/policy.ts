import type { Level } from '../../../core/contracts/index.ts';
type Range = readonly [min: number, max: number];
export const policy = {
  seats: { min: 2, max: 8, usual: 4 },
  settings: { hand: 5, joker: true, shout: true, many: true, shield: false, bust: 20, finish: 'first' },
  pace: { turnMs: 20_000, think: [1_100, 2_300] as Range, resultMs: 8_000 },
  attack: { '2': 2, A: 3, As: 5, X1: 5, X2: 7 } as Record<string, number>,      // 공격 카드가 먹이는 장수. 스페이드 A만 다르다
  caught: 1,                                       // 남이 먼저 외쳤을 때 받는 장수
  spare: 10,                                       // 처음 나눠 준 뒤 더미에 적어도 이만큼은 남긴다. 사람이 많으면 처음 장수를 줄인다
  more: { limitMs: 10_000, think: [380, 620] as Range },   // 같은 숫자를 이어 낼 때 기다려 주는 시간과, AI가 다음 장을 내기까지
  aloneThink: [2_300, 3_600] as Range,             // 누가 한 장 남았을 때 다음 AI가 기다려 주는 시간. 외칠 틈
  shoutMs: { own: [500, 1_500] as Range, other: [1_100, 2_600] as Range },
  brains: { low: { wits: [.2, .5], sharp: [.15, .4] }, mid: { wits: [.6, .85], sharp: [.4, .65] }, high: { wits: [.95, 1], sharp: [.7, .9] } } satisfies Record<Level, { wits: Range; sharp: Range }>,
} as const;
