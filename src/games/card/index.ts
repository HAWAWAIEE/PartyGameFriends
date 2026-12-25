// 카드 게임 묶음의 규칙 쪽 진입점
import type { Games } from '../../core/contracts/index.ts';
import { oldmaid } from './oldmaid/logic.ts';
import { onecard } from './onecard/logic.ts';
import { poker } from './poker/logic.ts';

export const cardGames: Games = [poker, onecard, oldmaid];
