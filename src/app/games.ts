// 담겨 있는 게임의 규칙. 게임을 더하려면 여기와 screens.ts에 한 줄씩 넣는다.
import type { Games } from '../core/contracts/index.ts';
import { arcadeGames } from '../games/arcade/index.ts';
import { cardGames } from '../games/card/index.ts';

export const games: Games = [...cardGames, ...arcadeGames];
