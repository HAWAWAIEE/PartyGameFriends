import type { GameResult, Games, HostPanel, MemberView, Random, RoomSnapshot, RoomView } from '../contracts/index.ts';
import { gameOf } from './room.ts';
import { gameView, hostPanel, memberView, resultsOf, roomView } from './view.ts';

export { createRoom, nextWake, step, type Ctx, type Effect, type FreshInvite, type RoomInput, type StepResult } from './room.ts';

export interface MemberScreen { room: RoomView; view: unknown; member: MemberView; host: HostPanel | null; results: GameResult[] | null }
/** 멤버에게 보낼 화면을 만드는 함수를 돌려준다. 판은 한 번만 되살린다 */
export function screensOf(r: RoomSnapshot, games: Games, random: Random): (member: string) => MemberScreen {
  const round = r.play ? gameOf(games, r.game)!.resume(r.play.data, random) : null, final = r.phase === 'ended' ? resultsOf(r, games) : null;
  return id => {
    const m = r.members.find(x => x.id === id)!;
    return { room: roomView(r, games, round, m.seat), view: gameView(r, games, round, m.seat, id, true), member: memberView(r, games, id), host: m.role === 'host' ? hostPanel(r) : null, results: final };
  };
}
/** 이 저장본을 지금의 게임들로 이어 갈 수 있는지. 없는 게임이거나 게임의 버전이 바뀌었으면 못 읽는다 */
export const readable = (r: RoomSnapshot, games: Games): boolean =>
  [r.game, r.nextGame, ...Object.keys(r.tables)].every(id => { const g = gameOf(games, id); return g && r.tables[id]?.v === g.v && g.schema.table.safeParse(r.tables[id].table).success && g.schema.settings.safeParse(r.tables[id].settings).success; });
