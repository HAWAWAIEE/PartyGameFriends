// 화면의 시작점. 코어의 껍데기에 우리 게임과 이름을 끼운다.
import { runApp } from '../core/client/index.ts';
import { fan } from '../games/card/screens.ts';
import { games } from './games.ts';
import { APP, LICENSE, SHELF, SOURCE, WEB } from './name.ts';
import { groups } from './screens.ts';

runApp({ name: APP, source: SOURCE, web: WEB, license: LICENSE, storage: SHELF, art: fan, shelf: { groups, logics: games } });
