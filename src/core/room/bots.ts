// 빈자리에 앉힐 AI를 뽑는다. 이름과 실력대는 여기서, 실력과 성향은 게임이 정한다.
import type { Bot, GameLogic, Level, Random } from '../contracts/index.ts';
import { policy } from '../policy/index.ts';

const shuffle = <T>(a: T[], random: Random): T[] => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
/** 실력대는 고르게 섞고, 이름은 이미 만난 이름을 피한다 */
export function botsFor(game: GameLogic, n: number, levels: readonly Level[], random: Random, taken: readonly string[] = []): Bot[] {
  const order: Level[] = []; while (order.length < n) order.push(...shuffle([...levels], random));
  const free = policy.botNames.filter(x => !taken.includes(x)), names = shuffle([...(free.length >= n ? free : policy.botNames)], random), brains = game.brains(order.slice(0, n), random);
  return brains.map((brain, i) => ({ id: 'b' + Math.floor(random() * 2 ** 40).toString(36), name: names[i], level: order[i], brain }));
}
