// 어떤 게임을 어떤 설정으로 할지. 첫 화면과 메뉴가 함께 쓴다.
import type { Level, RoomSetup } from '../contracts/index.ts';
import { LEVEL, type GameGroup, type GameScreen } from '../screen/index.ts';
import type { GameLogic } from '../contracts/index.ts';

/** 담겨 있는 게임. 규칙 쪽과 화면 쪽을 id로 맞춘다 */
export interface Shelf { groups: readonly GameGroup[]; logics: readonly GameLogic[] }
export interface Setup { name: string; game: string; size: number; levels: string[]; settings: Record<string, unknown> }
export const LEVELS: [string, string][] = (['low', 'mid', 'high'] as Level[]).map(l => [l, LEVEL[l]]);
export const screensIn = (s: Shelf): GameScreen[] => s.groups.flatMap(g => g.games);
export const screenOf = (s: Shelf, id: string) => screensIn(s).find(g => g.id === id);
export const logicOf = (s: Shelf, id: string) => s.logics.find(g => g.id === id)!;
export const sizesOf = (s: Shelf, id: string) => { const { min, max } = logicOf(s, id).seats; return Array.from({ length: max - min + 1 }, (_, i) => min + i); };
/** 멀리 있는 친구와 하는 방은 서버에서 돌아서, 방장 기기가 있어야 하는 실시간 게임을 못 한다 */
export const farShelf = (s: Shelf): Shelf => { const logics = s.logics.filter(g => !g.live); return { logics, groups: s.groups.map(g => ({ ...g, games: g.games.filter(x => logics.some(l => l.id === x.id)) })).filter(g => g.games.length) }; };
export const settingsOf = (s: Shelf, x: Pick<Setup, 'game' | 'settings'>): any => x.settings[x.game] ?? logicOf(s, x.game).settings;
/** 게임을 고르면 인원도 그 게임에 맞춘다 */
export const withGame = <T extends Setup>(s: Shelf, x: T, game: string): T => { const { min, max } = logicOf(s, game).seats; return { ...x, game, size: Math.min(max, Math.max(min, x.size)) }; };
export const withField = <T extends Setup>(s: Shelf, x: T, key: string, k: string): T => { const f = screenOf(s, x.game)!.fields.find(f => f.key === key)!; return { ...x, settings: { ...x.settings, [x.game]: f.set(settingsOf(s, x), k) } }; };
/** 지난번 설정. 그 사이 게임이나 설정의 모양이 바뀌었으면 그 부분만 처음 값으로 */
export function tidy(s: Shelf, x: Partial<Setup> | null): Setup {
  const game = x?.game && screenOf(s, x.game) ? x.game : screensIn(s)[0].id, levels = (x?.levels ?? []).filter(l => LEVELS.some(([k]) => k === l)), settings = Object.fromEntries(Object.entries(x?.settings ?? {}).filter(([id, v]) => screenOf(s, id) && logicOf(s, id).schema.settings.safeParse(v).success));
  return withGame(s, { name: typeof x?.name === 'string' ? x.name : '', size: Number.isInteger(x?.size) ? x!.size! : logicOf(s, game).seats.usual, levels: levels.length ? levels : LEVELS.map(([k]) => k), settings, game }, game);
}
export const roomOf = (s: Shelf, x: Setup): RoomSetup => ({ name: x.name, game: x.game, settings: settingsOf(s, x), size: x.size, levels: x.levels as Level[] });
