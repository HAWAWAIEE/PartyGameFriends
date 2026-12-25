// 방의 규칙: 누가 앉아 있고 지금 무엇을 할 차례인지. 바깥 세계를 부르지 않고, 할 일을 effects로 돌려준다.
// 어떤 게임인지는 모른다. 게임의 상태는 열어 보지 않고, 규격(GameLogic)에 있는 함수만 부른다.
import { IllegalAction, type Bot, type ClientCommand, type CloseReason, type ErrorCode, type GameLogic, type Games, type HostAction, type Level, type Member, type Random, type RoomSnapshot, type Round, type Seat, type Who } from '../contracts/index.ts';
import { policy } from '../policy/index.ts';
import { botsFor } from './bots.ts';
import { gameView, roomView, whoAt, limitOf } from './view.ts';

export interface Ctx { now: number; random: Random; games: Games }
/** 초대를 만들 때 필요한 난수 비밀값은 host가 만들고, 방은 해시만 받는다 */
export interface FreshInvite { id: string; secretHash: string }
export type RoomInput =
  | { type: 'join'; conn: string; member: string; secretHash: string; deviceHash: string }
  | { type: 'presence'; online: string[] }
  | { type: 'command'; member: string; command: Exclude<ClientCommand, { type: 'join' }>; fresh: FreshInvite | null }
  | { type: 'wake' }
  | { type: 'finish'; round: number; outcome: unknown };   // 실시간으로 하던 판이 끝났다
export type Effect =
  | { type: 'admit'; conn: string; member: string }
  | { type: 'hold'; conn: string; member: string }        // 새 기기: 방장의 확인을 기다린다
  | { type: 'refuse'; conn: string; code: ErrorCode }
  | { type: 'releaseHeld'; member: string; allow: boolean }
  | { type: 'kick'; member: string; reason: CloseReason }
  | { type: 'reject'; member: string; code: ErrorCode }
  | { type: 'invited'; member: string }                   // 방장에게 새 링크를 알린다
  | { type: 'destroy' };
export interface StepResult { state: RoomSnapshot; effects: Effect[] }

const newMember = (id: string, name: string, role: Member['role'], secretHash: string): Member => ({
  id, name, role, state: 'issued', secretHash, deviceHash: null, waitingHash: null, online: false, seat: null,
  wantsSeat: true, leaving: false, away: false, timeouts: 0, ready: false,
});
export const gameOf = (games: Games, id: string): GameLogic | null => games.find(g => g.id === id) ?? null;
const fit = (g: GameLogic, n: number) => Math.min(g.seats.max, Math.max(g.seats.min, n));

export function createRoom(o: { roomId: string; hostName: string; host: FreshInvite; game: string; settings: unknown; size: number; levels: Level[] }, ctx: Ctx): RoomSnapshot {
  const g = gameOf(ctx.games, o.game), settings = g?.schema.settings.safeParse(o.settings); if (!g || !settings?.success) throw new Error('unknown game or settings');
  const size = fit(g, o.size), r: RoomSnapshot = {
    v: 2, roomId: o.roomId, phase: 'idle', game: g.id, settings: settings.data, nextGame: g.id, nextSize: size, levels: o.levels,
    tables: { [g.id]: { v: g.v, settings: settings.data, table: g.open() } }, round: 0, turn: 0, seats: Array(size).fill(null),
    play: null, dealt: [], log: [], deadlines: [], members: [newMember(o.host.id, o.hostName, 'host', o.host.secretHash)], knocks: [], usedNames: [], endRequested: false,
  };
  const room = new Room(r, ctx); room.arrangeSeats(); room.watchEmpty();
  return r;
}
/** 상태를 바꾸는 유일한 길. 받은 state는 건드리지 않는다 */
export function step(state: RoomSnapshot, input: RoomInput, ctx: Ctx): StepResult {
  const room = new Room(structuredClone(state), ctx);
  room.handle(input);
  return { state: room.r, effects: room.effects };
}
export const nextWake = (r: RoomSnapshot): number | null => r.deadlines.length ? Math.min(...r.deadlines.map(d => d.at)) : null;

class Room {
  effects: Effect[] = [];
  r: RoomSnapshot; ctx: Ctx; round: Round | null;
  constructor(r: RoomSnapshot, ctx: Ctx) { this.r = r; this.ctx = ctx; this.round = r.play ? this.#game.resume(r.play.data, ctx.random) : null; }

  handle(input: RoomInput) {
    const r = this.r;
    if (input.type === 'join') this.#join(input);
    else if (input.type === 'presence') { for (const m of r.members) m.online = input.online.includes(m.id); }
    else if (input.type === 'wake') this.#wake();
    else if (input.type === 'finish') { if (r.phase === 'playing' && r.round === input.round && this.#turn()?.live) { this.round!.finish!(input.outcome); this.#goOn(true); } }
    else {
      const m = this.#member(input.member);
      if (!m || m.state !== 'claimed') { this.effects.push({ type: 'reject', member: input.member, code: 'NOT_JOINED' }); return; }
      const bad = this.#command(m, input.command, input.fresh);
      if (bad) this.effects.push({ type: 'reject', member: m.id, code: bad });
    }
    this.watchEmpty(); this.#limitTurn();
    if (r.phase === 'idle' && this.#eligible().ok) this.#deadline('deal', policy.time.dealSoonMs, { keep: true });
  }

  get #game(): GameLogic { return gameOf(this.ctx.games, this.r.game)!; }
  get #table(): any { return this.r.tables[this.r.game].table; }
  /** 새로 앉거나 판 사이에 무언가 할 때 쓸 설정. 방장이 바꿔 둔 다음 설정을 먼저 쓴다 */
  get #coming(): unknown { return this.r.tables[this.r.game].settings; }
  #who(seat: Seat): Who { return whoAt(this.r, seat)!; }
  #member(id: string) { return this.r.members.find(m => m.id === id); }
  #memberAt(seat: Seat) { const s = this.r.seats[seat]; return s?.kind === 'human' ? this.#member(s.member)! : null; }
  #botAt(seat: Seat) { const s = this.r.seats[seat]; return s?.kind === 'ai' ? s.bot : null; }
  #turn() { return this.r.phase === 'playing' ? this.round!.turn() : null; }
  #deadline(kind: 'bot' | 'turn' | 'reflex' | 'deal' | 'expire', after: number, o: { keep?: boolean; seat?: Seat; action?: unknown } = {}) {
    const r = this.r; if (o.keep && r.deadlines.some(d => d.kind === kind)) return;
    if (kind !== 'reflex') this.#clear(kind);
    r.deadlines.push({ kind, at: Math.ceil(this.ctx.now + after), round: r.round, turn: r.turn, ...(o.seat === undefined ? {} : { seat: o.seat, action: o.action }) });
  }
  #clear(...kinds: string[]) { this.r.deadlines = this.r.deadlines.filter(d => !kinds.includes(d.kind)); }
  /** 모두 나간 방은 잠시 뒤 스스로 사라진다 */
  watchEmpty() {
    if (this.r.members.some(m => m.online)) this.#clear('expire'); else this.#deadline('expire', policy.time.emptyRoomMs, { keep: true });
  }

  // ---------- 출입 ----------
  #join({ conn, member, secretHash, deviceHash }: Extract<RoomInput, { type: 'join' }>) {
    const m = this.#member(member);
    if (!m || m.state === 'revoked' || m.secretHash !== secretHash) { this.effects.push({ type: 'refuse', conn, code: 'BAD_INVITE' }); return; }
    // 방장의 링크는 방장 권한 그 자체라, 새 기기에서도 물어볼 사람 없이 옮겨 간다
    if (m.state === 'claimed' && m.deviceHash !== deviceHash) {
      if (m.role === 'guest') { m.waitingHash = deviceHash; this.effects.push({ type: 'hold', conn, member }); return; }
      this.effects.push({ type: 'kick', member, reason: 'otherDevice' });
    }
    m.state = 'claimed'; m.deviceHash = deviceHash; m.online = true; m.away = false; m.timeouts = 0;
    this.effects.push({ type: 'admit', conn, member });
    if (this.r.phase === 'idle') this.arrangeSeats();
  }

  #command(m: Member, c: Extract<RoomInput, { type: 'command' }>['command'], fresh: FreshInvite | null): ErrorCode | null {
    const r = this.r;
    switch (c.type) {
      case 'act': {
        const t = this.#turn(); if (!t || m.seat === null || c.round !== r.round || c.turn !== r.turn || !(t.seats.includes(m.seat) || t.also?.includes(m.seat))) return 'LATE';
        const action = this.#game.schema.action.safeParse(c.action); if (!action.success) return 'BAD_MESSAGE';
        m.timeouts = 0; m.away = false;
        try { this.#act(m.seat, action.data); return null; } catch (e) { if (e instanceof IllegalAction) return 'BAD_ACTION'; throw e; }
      }
      case 'game': {
        const command = this.#game.schema.command?.safeParse(c.command); if (!command?.success) return 'BAD_MESSAGE';
        if (m.seat === null || r.phase === 'playing' || !this.#game.command!(this.#table, this.#who(m.seat), command.data, this.#coming)) return 'NOT_ALLOWED';
        m.away = false; return null;
      }
      case 'next': {
        if (r.phase !== 'result') return 'LATE';
        m.ready = true; m.away = false; m.timeouts = 0;
        if (r.members.filter(x => x.online && x.seat !== null && !x.away).every(x => x.ready)) this.#deal();
        return null;
      }
      case 'sit': {
        m.away = false; m.timeouts = 0;
        if (m.leaving) m.leaving = false; else if (m.seat === null) m.wantsSeat = true;
        if (r.phase === 'idle') this.arrangeSeats();
        return null;
      }
      case 'leave': { this.#leave(m); return null; }
      case 'host': return m.role === 'host' ? this.#host(c.action, fresh) : 'NOT_ALLOWED';
    }
  }
  #leave(m: Member) {
    m.wantsSeat = false; if (m.seat === null) return;
    m.leaving = true;
    const t = this.#turn(); if (t?.live) return; // 남은 판은 AI가 대신 한다
    if (t?.seats.includes(m.seat)) this.#act(m.seat, this.round!.giveUp(m.seat));
    else if (this.r.phase !== 'playing') this.arrangeSeats();
  }
  #host(a: HostAction, fresh: FreshInvite | null): ErrorCode | null {
    const r = this.r;
    if (a.do === 'setGame') {
      const g = gameOf(this.ctx.games, a.game); if (!g) return 'BAD_MESSAGE';
      r.tables[g.id] ??= { v: g.v, settings: g.settings, table: g.open() }; r.nextGame = g.id; r.nextSize = fit(g, r.nextSize);
      if (r.phase === 'idle') { this.#changeGame(); this.arrangeSeats(true); } return null;
    }
    if (a.do === 'setSettings') {
      const g = gameOf(this.ctx.games, r.nextGame)!, s = g.schema.settings.safeParse(a.settings); if (!s.success) return 'BAD_MESSAGE';
      r.tables[g.id].settings = s.data; if (r.phase === 'idle') r.settings = s.data; return null;
    }
    if (a.do === 'setSize') { r.nextSize = fit(gameOf(this.ctx.games, r.nextGame)!, a.size); if (r.phase === 'idle') this.arrangeSeats(true); return null; }
    if (a.do === 'setLevels') { r.levels = [...new Set(a.levels)]; return null; }
    if (a.do === 'invite') {
      if (r.members.filter(m => m.state !== 'revoked').length >= policy.invite.maxMembers) return 'FULL';
      r.members.push(newMember(fresh!.id, a.name, 'guest', fresh!.secretHash));
      this.effects.push({ type: 'invited', member: fresh!.id }); return null;
    }
    if (a.do === 'answer') {
      const k = r.knocks.find(x => x.seat === a.seat && x.bot.name === a.name && x.state === 'asking'); if (!k) return 'LATE';
      if (a.allow) k.state = 'coming'; else r.knocks = r.knocks.filter(x => x !== k);
      if (r.phase !== 'playing') this.arrangeSeats(); return null;
    }
    if (a.do === 'call') {
      const seat = a.seat ?? this.#deadSeats().find(i => !r.knocks.some(k => k.seat === i)) ?? null;
      if (r.phase === 'ended' || seat === null || !this.#deadSeats().includes(seat) || r.knocks.some(k => k.seat === seat)) return 'LATE';
      r.knocks.push({ seat, bot: this.#newBots(1)[0], state: 'coming' });
      if (r.phase !== 'playing') this.arrangeSeats(); return null;
    }
    if (a.do === 'end') {
      if (r.phase === 'ended') return 'LATE';
      if (r.phase === 'playing') r.endRequested = true; else this.#end();
      return null;
    }
    if (a.do === 'restart') { if (r.phase !== 'ended') return 'NOT_ALLOWED'; this.#restart(); return null; }
    const m = this.#member(a.member); if (!m || m.role === 'host') return 'NOT_ALLOWED';
    if (a.do === 'allowDevice') {
      if (!m.waitingHash) return 'LATE';
      if (a.allow) {
        this.effects.push({ type: 'kick', member: m.id, reason: 'otherDevice' });
        m.deviceHash = m.waitingHash; m.online = true; m.away = false; m.timeouts = 0;
      }
      m.waitingHash = null; this.effects.push({ type: 'releaseHeld', member: m.id, allow: a.allow });
      return null;
    }
    // 취소와 재발급은 지금 연결을 끊는다. 재발급이면 자리와 전적은 그대로 두고 새 링크를 기다린다
    this.effects.push({ type: 'kick', member: m.id, reason: 'revoked' }, { type: 'releaseHeld', member: m.id, allow: false });
    m.online = false; m.deviceHash = null; m.waitingHash = null;
    if (a.do === 'revoke') { m.state = 'revoked'; this.#leave(m); }
    else { m.state = 'issued'; m.secretHash = fresh!.secretHash; this.effects.push({ type: 'invited', member: m.id }); }
    return null;
  }

  // ---------- 자리: 판과 판 사이에만 바뀐다 ----------
  #standUp() {
    for (const m of this.r.members) if (m.leaving) { this.#game.leave(this.#table, this.#who(m.seat!)); this.r.seats[m.seat!] = null; m.seat = null; m.leaving = false; }
  }
  /** resize: 자리 수까지 맞춘다. 자리 번호가 바뀌므로 화면에 지난 판이 남아 있지 않을 때만 한다 */
  arrangeSeats(resize = false) {
    const r = this.r; this.#standUp();
    if (resize) this.#resize();
    for (const m of r.members) if (m.wantsSeat && m.seat === null && m.online && m.state === 'claimed') {
      const dead = this.#deadSeats(), free = dead.length ? dead : r.seats.flatMap((s, i) => !s || s.kind === 'ai' ? [i] : []); if (!free.length) break; // 빈자리가 날 때까지 관전
      const seat = free[Math.floor(this.ctx.random() * free.length)];
      this.#retireBot(seat); r.knocks = r.knocks.filter(k => k.seat !== seat); r.seats[seat] = { kind: 'human', member: m.id }; m.seat = seat; m.wantsSeat = false;
      this.#game.sit(this.#table, this.#who(seat), null, this.#coming);
    }
    // 탈락한 AI는 방장이 새 사람을 받을 때까지 그 자리에 남는다
    for (const k of r.knocks) if (k.state === 'coming') { this.#retireBot(k.seat); this.#seatBot(k.seat, k.bot); }
    r.knocks = r.knocks.filter(k => k.state === 'asking');
    const empty = r.seats.flatMap((s, i) => s ? [] : [i]); if (empty.length) this.#newBots(empty.length).forEach((bot, k) => this.#seatBot(empty[k], bot));
  }
  /** 늘리면 빈자리를 붙이고, 줄이면 AI의 자리부터 뺀다. 사람은 내보내지 않는다 */
  #resize() {
    const r = this.r; while (r.seats.length < r.nextSize) r.seats.push(null);
    while (r.seats.length > r.nextSize) {
      const out = [r.seats.indexOf(null), this.#deadSeats()[0] ?? -1, r.seats.findLastIndex(s => s?.kind === 'ai')].find(i => i >= 0); if (out === undefined) return;
      this.#retireBot(out); r.seats.splice(out, 1); const moved = (i: Seat) => i > out ? i - 1 : i;
      for (const m of r.members) if (m.seat !== null) m.seat = moved(m.seat);
      r.knocks = r.knocks.filter(k => k.seat !== out).map(k => ({ ...k, seat: moved(k.seat) }));
      this.#game.seatGone?.(this.#table, out, r.seats.length);
    }
  }
  /** 고른 게임으로 바꾼다. 사람은 자리를 지키고, AI는 그 게임을 할 줄 아는 새 AI로 바뀐다. 하던 게임의 전적은 tables에 남는다 */
  #changeGame() {
    const r = this.r; this.#standUp();
    if (r.nextGame !== r.game) {
      r.seats.forEach((s, seat) => { if (s) this.#game.leave(this.#table, this.#who(seat)); if (s?.kind === 'ai') r.seats[seat] = null; });
      r.game = r.nextGame; r.knocks = []; this.round = null; r.play = null; r.dealt = []; r.log = [];
      r.seats.forEach((s, seat) => { if (s) this.#game.sit(this.#table, this.#who(seat), null, this.#coming); });
    }
    r.settings = this.#coming;
  }
  #seatBot(seat: Seat, bot: Bot) { this.r.seats[seat] = { kind: 'ai', bot }; this.#game.sit(this.#table, this.#who(seat), bot, this.#coming); }
  #retireBot(seat: Seat) { if (this.#botAt(seat)) this.#game.leave(this.#table, this.#who(seat)); this.r.seats[seat] = null; }
  #isOut(seat: Seat) { return this.#game.out?.(this.#table, this.#who(seat)) ?? false; }
  /** 이대로는 다음 판을 못 하는 AI의 자리 */
  #deadSeats() { return this.r.seats.flatMap((s, i) => s?.kind === 'ai' && this.#isOut(i) ? [i] : []); }
  #newBots(n: number): Bot[] {
    const r = this.r, here = [...r.seats.flatMap(s => s?.kind === 'ai' ? [s.bot.name] : []), ...r.knocks.map(k => k.bot.name)];
    if (policy.botNames.length - r.usedNames.length < n) r.usedNames = here;
    const bots = botsFor(this.#game, n, r.levels, this.ctx.random, r.usedNames); r.usedNames.push(...bots.map(b => b.name)); return bots;
  }

  // ---------- 판 진행 ----------
  /** 이번 판에 낄 자리. 끊겼거나 자리를 비운 사람은 건너뛰고, 사람이 한 명도 없으면 시작하지 않는다 */
  #eligible() {
    let humans = 0;
    const seats = this.r.seats.flatMap((s, seat) => {
      if (!s || this.#isOut(seat)) return [];
      if (s.kind === 'human') { const m = this.#member(s.member)!; if (!m.online || m.away || m.leaving) return []; humans++; }
      return [seat];
    });
    return { seats, ok: humans > 0 && seats.length >= this.#game.seats.min };
  }
  #deal() {
    const r = this.r; this.#clear('deal');
    if (r.phase === 'playing' || r.phase === 'ended') return;
    this.#changeGame(); this.arrangeSeats(true); this.round = null; r.play = null; r.log = []; r.dealt = []; for (const m of r.members) m.ready = false;
    const { seats, ok } = this.#eligible();
    if (!ok) { r.phase = 'idle'; return; }
    r.round++; r.turn = 1; r.phase = 'playing'; r.dealt = seats;
    const { round, events } = this.#game.start(this.#table, { no: r.round, seats: seats.map(s => this.#who(s)), size: r.seats.length, settings: r.settings, random: this.ctx.random });
    this.round = round; r.log = events; this.#clear('bot', 'turn', 'reflex');
    this.#goOn(true);
  }
  #act(seat: Seat, action: unknown) {
    const { events, same } = this.round!.act(seat, action); this.r.log.push(...events);
    if (!same) { this.r.turn++; this.#clear('bot', 'turn', 'reflex'); }
    this.#goOn(!same);
  }
  /** 행동 하나가 끝난 뒤: 저장하고, 끝났으면 정산하고, 아니면 다음을 기다린다. fresh는 새 단계인지 */
  #goOn(fresh: boolean) {
    const r = this.r, round = this.round!; r.play = { data: round.save() };
    const t = round.turn(); if (!t) return this.#settle(); if (t.live) return;
    const leaver = t.seats.find(s => this.#memberAt(s)?.leaving); if (leaver !== undefined) return this.#act(leaver, round.giveUp(leaver));
    this.#limitTurn();
    if (t.seats.some(s => this.#botAt(s))) {
      const watched = round.alive().some(s => this.#memberAt(s)), [a, b] = t.think ?? this.#game.pace?.think ?? policy.time.botThinkMs; // 패의 세기가 시간으로 새지 않게 순수한 난수로 정한다
      this.#deadline('bot', watched ? a + (b - a) * this.ctx.random() : policy.time.botThinkFastMs, { keep: true });
    }
    if (fresh && this.#game.reflex) for (const seat of t.also ?? []) {
      const bot = this.#botAt(seat), x = bot && this.#game.reflex(bot.brain, roomView(r, this.ctx.games, round, seat), gameView(r, this.ctx.games, round, seat, bot.id, false), this.ctx.random);
      if (x) this.#deadline('reflex', x.afterMs, { seat, action: x.action });
    }
  }
  /** 기다리는 사람이 있을 때만 시간을 잰다. 혼자 할 때는 재촉하지 않는다. 게임이 시간을 정했으면 언제나 잰다 */
  #limitTurn() {
    const t = this.#turn(); if (!t || t.live) return;
    if (t.limitMs) return this.#deadline('turn', limitOf(this.#game, t), { keep: true });
    const humans = t.seats.flatMap(s => this.#memberAt(s)?.id ?? []);
    if (humans.length && this.r.members.some(m => m.online && !(humans.length === 1 && humans[0] === m.id))) this.#deadline('turn', limitOf(this.#game, t), { keep: true });
  }
  #settle() {
    const r = this.r; this.#game.settle(this.#table, this.round!, r.dealt.map(s => this.#who(s)));
    r.phase = 'result'; this.#clear('bot', 'turn', 'reflex');
    if (r.endRequested) return this.#end();
    for (const seat of this.#deadSeats()) if (r.dealt.includes(seat) && !r.knocks.some(k => k.seat === seat)) r.knocks.push({ seat, bot: this.#newBots(1)[0], state: 'asking' });
    this.#deadline('deal', this.#game.pace?.resultMs ?? policy.time.resultMs);
  }
  #end() {
    const r = this.r; r.phase = 'ended'; r.endRequested = false; r.knocks = []; this.round = null; r.play = null; r.log = []; r.dealt = []; this.#clear('deal', 'bot', 'turn', 'reflex');
    r.seats.forEach((s, i) => { if (s?.kind === 'ai') this.#retireBot(i); });
  }
  #restart() {
    const r = this.r, g = gameOf(this.ctx.games, r.nextGame)!;
    for (const m of r.members) Object.assign(m, { seat: null, leaving: false, wantsSeat: m.state === 'claimed', ready: false, away: false, timeouts: 0 });
    for (const [id, t] of Object.entries(r.tables)) t.table = gameOf(this.ctx.games, id)!.open();
    Object.assign(r, { phase: 'idle', game: g.id, settings: r.tables[g.id].settings, seats: Array(r.nextSize).fill(null), knocks: [], usedNames: [], round: 0, turn: 0 });
    this.arrangeSeats();
  }

  // ---------- 알람: 두 번 울리거나 늦게 울려도, 지나간 판과 차례의 것이면 버린다 ----------
  #wake() {
    const r = this.r, due = r.deadlines.filter(d => d.at <= this.ctx.now).sort((a, b) => a.at - b.at);
    r.deadlines = r.deadlines.filter(d => d.at > this.ctx.now);
    for (const d of due) {
      if (d.kind === 'expire') { this.effects.push({ type: 'destroy' }); return; }
      if (d.kind === 'deal') { this.#deal(); continue; }
      const now = () => { const t = d.round === r.round && d.turn === r.turn ? this.#turn() : null; return t; }, t = now(); if (!t) continue;
      if (d.kind === 'bot') { const seat = t.seats.find(s => this.#botAt(s)); if (seat !== undefined) this.#botTurn(seat); continue; }
      if (d.kind === 'reflex') { try { this.#act(d.seat!, d.action); } catch (e) { if (!(e instanceof IllegalAction)) throw e; } continue; } // 그 사이에 다른 사람이 먼저 했으면 그만둔다
      for (const seat of t.seats) {
        if (!now()?.seats.includes(seat)) continue; const m = this.#memberAt(seat);
        if (m && !t.limitMs && ++m.timeouts >= 2) m.away = true; // 두 번 연속 시간이 다 되면 다음 판부터 건너뛴다
        if (m || t.limitMs) this.#act(seat, this.round!.giveUp(seat));
      }
    }
  }
  #botTurn(seat: Seat) {
    const bot = this.#botAt(seat)!, action = this.#game.decide(bot.brain, roomView(this.r, this.ctx.games, this.round, seat), gameView(this.r, this.ctx.games, this.round, seat, bot.id, false), this.ctx.random);
    try { this.#act(seat, action); } catch (e) {
      if (!(e instanceof IllegalAction)) throw e;
      console.error('bot chose an illegal action', this.r.game, action); this.#act(seat, this.round!.giveUp(seat));
    }
  }
}
