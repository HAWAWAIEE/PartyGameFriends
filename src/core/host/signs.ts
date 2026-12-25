// 한 사람의 손짓을 나머지에게 전한다. 저장하지 않고, 방에 알리지 않는다. 지금 차례인 사람과 끼어들 수 있는 사람 것만 받는다.
import type { GameLogic, Games, Random, RoomSnapshot, Seat, SignDown, SignUp } from '../contracts/index.ts';
import { policy } from '../policy/index.ts';

export class SignRelay {
  #games: Games; #random: Random; #now: () => number; #send: (member: string, m: SignDown) => void; #members: () => string[];
  #room: { round: number; turn: number; seats: Seat[]; of: Map<string, Seat>; game: GameLogic } | null = null; #heard = new Map<string, { at: number; n: number }>();
  constructor(o: { games: Games; random: Random; now: () => number; send: (member: string, m: SignDown) => void; members: () => string[] }) { this.#games = o.games; this.#random = o.random; this.#now = o.now; this.#send = o.send; this.#members = o.members; }
  sync(r: RoomSnapshot | null) {
    const game = r && this.#games.find(g => g.id === r.game); if (!r || !game?.sign || r.phase !== 'playing' || !r.play) { this.#room = null; return; }
    const t = game.resume(r.play.data, this.#random).turn(); this.#room = { round: r.round, turn: r.turn, seats: [...t?.seats ?? [], ...t?.also ?? []], of: new Map(r.members.flatMap(m => m.seat === null ? [] : [[m.id, m.seat]])), game };
  }
  hear(member: string, m: SignUp) {
    const r = this.#room, seat = r?.of.get(member), now = this.#now(), h = this.#heard.get(member); if (!r || seat === undefined || m.round !== r.round || m.turn !== r.turn || !r.seats.includes(seat)) return;
    if (!h || now - h.at >= 1000) this.#heard.set(member, { at: now, n: 1 }); else if (++h.n > policy.sign.perSec) return;
    const data = m.data === null ? { success: true, data: null } : r.game.sign!.safeParse(m.data); if (!data.success) return;
    for (const id of this.#members()) if (id !== member) this.#send(id, { type: 'sign', seat, round: m.round, turn: m.turn, n: m.n, data: data.data });
  }
}
