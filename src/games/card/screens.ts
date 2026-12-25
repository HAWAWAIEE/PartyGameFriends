// 카드 게임 묶음의 화면 쪽 진입점
import type { GameGroup } from '../../core/screen/index.ts';
import { oldmaidScreen } from './oldmaid/screen/index.ts';
import { onecardScreen } from './onecard/screen/index.ts';
import { pokerScreen } from './poker/screen/index.ts';

export { fan } from './common/screen.ts';
export const cardScreens: GameGroup = { name: 'Card Games', games: [pokerScreen, onecardScreen, oldmaidScreen] };
