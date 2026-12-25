import type { Level } from '../../../core/contracts/index.ts';
import type { Brain, Settings } from './contracts.ts';
type Range = readonly [min: number, max: number];
const HZ = 30;
export const policy = {
  hz: HZ, seats: { min: 2, max: 8, usual: 4 }, resultMs: 12_000,
  settings: { mode: 'death', seconds: 120, speed: 'mid', bite: true, ink: true, ice: true, flip: true } satisfies Settings,
  boards: [[3, 15, 20], [5, 17, 23], [8, 20, 27]] as const,      // 이 인원까지는 가로, 세로 몇 칸
  per: { slow: 7, mid: 5, fast: 4 },                             // 한 칸 가는 데 걸리는 때(1/30초)
  iceBy: 1.8,
  clearAtStart: 9,                                               // 시작할 때 앞으로 이만큼은 비어 있다
  length: 5, tail: 3, tailLeft: 2,                               // 처음 길이, 물리는 꼬리 끝 칸 수, 물려도 남는 칸 수
  backAfter: HZ * 2, waitAfter: HZ * .8,                         // 터지면 이만큼 뒤에 나오고, 나와서 잠깐 서 있는다
  last: { ink: HZ * 4, ice: HZ * 3, flip: HZ * 4 },
  holdFor: HZ * 12,                                              // AI가 좋은 때를 기다리는 가장 긴 시간
  trickEvery: [HZ * 4, HZ * 8] as Range, tricksAtOnce: 2,
  food: (n: number) => n + 2, dropEvery: 2,                      // 터지면 몸의 두 칸에 하나씩 먹이가 된다
  eventsFor: HZ * 1.5, eventsMost: 12,                           // 장면을 몇 개 놓쳐도 소식은 빠지지 않게
  endFor: HZ * 1.5,                                              // 끝난 뒤 마지막 장면을 보여 주는 동안
  points: { food: 1, tail: 1, catch: 5 },                        // 점수 내기: 먹이 하나, 뺏은 꼬리 한 칸, 한 명 잡기
  // 데스매치: 이만큼 지나면 벽이 한 줄씩 좁혀 온다. 조심하는 사람만 남아도 언젠가는 끝난다. 사람이 다 탈락하면 서두른다
  shut: { after: HZ * 45, every: HZ * 5, hurry: HZ * 1.5, warn: HZ * 2.5 },
  brains: {
    low: { care: [.3, .5], hunt: [0, .15], slip: [.12, .18] }, mid: { care: [.65, .8], hunt: [.15, .6], slip: [.04, .07] }, high: { care: [1, 1], hunt: [.35, .7], slip: [.002, .006] },
  } satisfies Record<Level, Record<keyof Brain, Range>>,
  stand: { care: .8, hunt: .1, slip: .02 } satisfies Brain,      // 자리를 비운 사람 대신 움직일 때
} as const;
