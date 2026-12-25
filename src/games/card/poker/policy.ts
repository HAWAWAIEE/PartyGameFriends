// 포커에서 사람이 정한 숫자. 계산은 하지 않는다.
import type { Level } from './contracts.ts';

type Range = readonly [min: number, max: number];
export const policy = {
  table: {
    settings: { variant: 'holdem', small: 5, big: 10, buyIn: 1000 },   // 처음 값
    blindChoices: [{ small: 5, big: 10 }, { small: 10, big: 20 }, { small: 25, big: 50 }, { small: 50, big: 100 }],
    buyInChoices: [500, 1000, 3000, 10_000],
    seats: { min: 2, max: 8, usual: 6 },
    maxDiscard: 3,       // 7명부터는 덱이 모자랄 수 있어서, 먼저 버린 카드를 다시 섞어 쓴다
    showLosers: true,    // 쇼다운까지 간 패는 진 쪽도 공개
  },
  bots: {
    // noise: 승률을 잘못 읽는 정도 / read: 상대 베팅을 보고 패를 좁혀 읽는 정도 / odds: 팟 오즈를 지키는 정도
    // position: 자리 활용 / mistake: 엉뚱한 선택 확률
    // loose: 참여 폭 / aggr: 공격성 / bluff: 블러핑 빈도 / size: 베팅 크기(팟 대비)
    bands: {
      low: {
        skill: { noise: [.12, .22], read: [0, .2], odds: [.1, .5], position: [0, .2], mistake: [.08, .18] },
        style: { loose: [.35, .75], aggr: [.1, .8], bluff: [0, .35], size: [.3, 1.1] },
      },
      mid: {
        skill: { noise: [.05, .10], read: [.3, .6], odds: [.6, .85], position: [.3, .7], mistake: [.02, .06] },
        style: { loose: [.20, .42], aggr: [.3, .8], bluff: [.03, .22], size: [.45, .9] },
      },
      high: {
        skill: { noise: [.01, .03], read: [.8, 1], odds: [.9, 1], position: [.8, 1], mistake: [0, .01] },
        style: { loose: [.17, .30], aggr: [.55, .9], bluff: [.05, .16], size: [.55, .8] },
      },
    } satisfies Record<Level, { skill: Record<string, Range>; style: Record<string, Range> }>,
    samples: { holdem: 160, draw: 110 },   // 승률을 어림할 때 돌려 보는 횟수
  },
} as const;
