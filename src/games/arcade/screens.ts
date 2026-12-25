// 아케이드 묶음의 화면 쪽 진입점
import type { GameGroup } from '../../core/screen/index.ts';
import { tailsScreen } from './tails/screen/index.ts';

export const arcadeScreens: GameGroup = { name: 'Arcade', games: [tailsScreen] };
