import { shuffle } from '../../common/index.ts';
import type { Brain, Level, Random } from '../contracts.ts';
import { policy } from '../policy.ts';

const STYLE = ['loose', 'aggr', 'bluff', 'size'] as const;
const between = ([a, b]: readonly [number, number], at: number) => a + (b - a) * at;

/** 실력은 실력대의 범위에서, 성향은 구간을 n등분해 서로 다른 칸에서 뽑아 한 테이블에 비슷한 AI가 몰리지 않게 한다 */
export function brains(levels: readonly Level[], random: Random): Brain[] {
  const n = levels.length, slot = Object.fromEntries(STYLE.map(k => [k, shuffle([...Array(n).keys()], random)]));
  return levels.map((level, i) => {
    const { skill, style } = policy.bots.bands[level];
    return {
      skill: Object.fromEntries(Object.entries(skill).map(([k, r]) => [k, between(r, random())])) as Brain['skill'],
      style: Object.fromEntries(STYLE.map(k => [k, between(style[k], (slot[k][i] + random()) / n)])) as Brain['style'],
    };
  });
}
