// 아케이드 묶음의 규칙 쪽 진입점
import type { Games } from '../../core/contracts/index.ts';
import { tails } from './tails/logic.ts';

export const arcadeGames: Games = [tails];
