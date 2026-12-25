// 사람마다 다른 화면을 만든다. 어떤 게임이든 같은 부분은 여기서, 게임의 화면은 그 게임의 view가 만든다.
import type { GameLogic, GameResult, Games, HostPanel, MemberView, RoomSnapshot, RoomView, Round, Seat, Who } from '../contracts/index.ts';
import { policy } from '../policy/index.ts';

/** 한 차례에 주는 시간 */
export const limitOf = (game: GameLogic, t: { limitMs?: number }) => t.limitMs ?? game.pace?.turnMs ?? policy.time.turnMs;
export function whoAt(r: RoomSnapshot, seat: Seat): Who | null {
  const s = r.seats[seat]; if (!s) return null;
  return s.kind === 'ai' ? { seat, kind: 'ai', id: s.bot.id, name: s.bot.name } : { seat, kind: 'human', id: s.member, name: r.members.find(m => m.id === s.member)!.name };
}
const logicOf = (r: RoomSnapshot, games: Games) => games.find(g => g.id === r.game)!;
const isOut = (r: RoomSnapshot, games: Games, seat: Seat) => !(r.phase === 'playing' && r.dealt.includes(seat)) && (logicOf(r, games).out?.(r.tables[r.game].table, whoAt(r, seat)!) ?? false);

export function roomView(r: RoomSnapshot, games: Games, round: Round | null, me: Seat | null): RoomView {
  const t = r.phase === 'playing' ? round!.turn() : null, deadline = r.deadlines.find(d => d.kind === 'turn' && d.round === r.round && d.turn === r.turn)?.at ?? null;
  return {
    phase: r.phase, round: r.round, game: { id: r.game, v: logicOf(r, games).v }, settings: r.settings,
    next: { game: r.nextGame, settings: r.tables[r.nextGame].settings, size: r.nextSize },
    turn: t && { seats: [...t.seats], also: [...t.also ?? []], no: r.turn, deadline, limit: limitOf(logicOf(r, games), t), live: t.live ?? false },
    seats: r.seats.map((s, seat) => {
      if (!s) return null; const m = s.kind === 'human' ? r.members.find(x => x.id === s.member)! : null;
      return { seat, name: whoAt(r, seat)!.name, kind: s.kind, offline: m ? !m.online : false, away: m ? m.away : false, out: isOut(r, games, seat), next: r.knocks.find(k => k.seat === seat && k.state === 'coming')?.bot.name ?? null };
    }),
    dealt: [...r.dealt], me, log: r.log,
  };
}
/** id: 보는 사람. 자리가 없어도 자기 전적은 본다 */
export const gameView = (r: RoomSnapshot, games: Games, round: Round | null, seat: Seat | null, id: string, person: boolean): any =>
  logicOf(r, games).view({ table: r.tables[r.game].table as object, round, settings: r.settings as object, seats: r.seats.map((_, i) => whoAt(r, i)), dealt: r.dealt, playing: r.phase === 'playing', me: { id, seat }, person });

export function memberView(r: RoomSnapshot, games: Games, id: string): MemberView {
  const m = r.members.find(x => x.id === id)!;
  return { id, name: m.name, role: m.role, ready: m.ready, seated: m.seat !== null && !m.leaving, out: m.seat !== null && isOut(r, games, m.seat) };
}
export const hostPanel = (r: RoomSnapshot): HostPanel => ({
  levels: [...r.levels], asking: r.knocks.filter(k => k.state === 'asking').map(k => ({ seat: k.seat, name: k.bot.name })),
  invites: r.members.filter(m => m.role === 'guest').map(m => ({ id: m.id, name: m.name, state: m.state, online: m.online, waitingDevice: m.waitingHash !== null, seated: m.seat !== null })),
});
/** 끝난 뒤에만 부른다. 한 판이라도 한 게임마다 하나씩. AI의 실력대와 성향이 여기서 처음 나간다 */
export const resultsOf = (r: RoomSnapshot, games: Games): GameResult[] => Object.entries(r.tables).flatMap(([game, t]) => {
  const g = games.find(x => x.id === game)!, outcome = g.results(t.table as object); return outcome ? [{ game, v: g.v, outcome }] : [];
});
