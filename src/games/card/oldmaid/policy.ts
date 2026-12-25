import type { Level } from '../../../core/contracts/index.ts';
type Range = readonly [min: number, max: number];
export const policy = {
  seats: { min: 2, max: 8, usual: 4 },
  pace: { turnMs: 20_000, think: [1_500, 3_200] as Range, resultMs: 8_000 },
  // think는 AI가 카드 사이에서 망설이는 시간이기도 하다
  teaseMs: [350, 900] as Range,          // AI가 카드를 올려 보기까지
  teaseJoker: .65,                       // 조커를 들고 있으면 이만큼은 조커를 올린다
  brains: { low: { bait: [.6, .95], tease: [.2, .5] }, mid: { bait: [.3, .6], tease: [.3, .7] }, high: { bait: [.08, .25], tease: [.5, .9] } } satisfies Record<Level, { bait: Range; tease: Range }>,
} as const;
