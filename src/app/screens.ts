// 첫 화면에 놓을 묶음과 순서. 게임을 더하려면 여기와 games.ts에 한 줄씩 넣는다.
import type { GameGroup } from '../core/screen/index.ts';
import { arcadeScreens } from '../games/arcade/screens.ts';
import { cardScreens } from '../games/card/screens.ts';

export const groups: readonly GameGroup[] = [cardScreens, arcadeScreens];
