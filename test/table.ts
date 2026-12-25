// 시험용 테이블: 가짜 시계로 방을 돌리고, 접속한 사람마다 받은 메시지를 모은다. 포커 시험이 쓰는 이름(view, act, rebuy)도 여기서 맞춘다
import { games } from '../src/app/games.ts';
import { memoryRoom, type LocalConn, type Shelf } from '../src/core/host/index.ts';
import { PROTOCOL, type ClientCommand, type CloseReason, type Games, type HostAction, type Level, type RoomSnapshot, type ServerMessage } from '../src/core/contracts/index.ts';
import { merge, type Action, type Game, type PokerView, type Results, type Settings, type Table as Chips } from '../src/games/card/poker/contracts.ts';
import { seeded } from './oracle.ts';

export type Screen = Extract<ServerMessage, { type: 'view' }>;
export const FIRST: Settings = { variant: 'holdem', small: 5, big: 10, buyIn: 1000 };
export class Player {
  got: ServerMessage[] = []; closed: CloseReason | null = null; conn: LocalConn; t: Table;
  constructor(t: Table) { this.t = t; this.conn = t.room.connect(m => { this.got.push(m); t.onMessage(this, m); }, r => { this.closed = r; }); }
  get screen() { return this.got.findLast(m => m.type === 'view') as Screen; }
  /** 포커 화면. 방의 정보와 합친 모양 */
  get view() { return merge(this.screen.room, this.screen.view as PokerView); }
  get net() { return (this.screen.view as PokerView).net; }
  /** 다른 게임의 화면 */
  seen<V>() { return this.screen.view as V; }
  last<T extends ServerMessage['type']>(type: T) { return this.got.findLast(m => m.type === type) as Extract<ServerMessage, { type: T }> | undefined; }
  send(c: ClientCommand) { return this.conn.send(JSON.stringify(c)); }
  join(link: { member: string; secret: string }, device = 'device-'.padEnd(20, 'x')) { return this.send({ type: 'join', v: PROTOCOL, member: link.member, secret: link.secret, device }); }
  act(action: Action | object) { const { round, turn } = this.screen.room; return this.send({ type: 'act', round, turn: turn!.no, action }); }
  rebuy() { return this.send({ type: 'game', command: { type: 'rebuy' } }); }
  host(action: HostAction) { return this.send({ type: 'host', action }); }
  /** 포커의 설정 한 가지만 바꾼다 */
  set(change: Partial<Settings>) { return this.host({ do: 'setSettings', settings: { ...this.screen.room.next.settings as Settings, ...change } }); }
  get myTurn() { const { phase, turn, me } = this.screen.room; return phase === 'playing' && me !== null && turn!.seats.includes(me); }
  async invite(name: string) { await this.host({ do: 'invite', name }); const m = this.last('invited')!; return { member: m.member, secret: m.secret }; }
  get standings() { return (this.screen.results!.find(x => x.game === 'poker')!.outcome as Results).standings; }
}
export class Table {
  time = 1_000_000; text: string | null = null; random: () => number; room!: ReturnType<typeof memoryRoom>; games: Games;
  onMessage: (p: Player, m: ServerMessage) => void = () => {};
  constructor(seed: number, list: Games = games) { this.random = seeded(seed); this.games = list; this.boot(); }
  /** 방을 새 실행 환경에서 다시 켠다. 저장본만 남고 메모리와 연결은 사라진다 */
  boot() { const shelf: Shelf = { get: () => this.text, set: t => { this.text = t; } }; this.room = memoryRoom({ games: this.games, shelf, random: this.random, now: () => this.time, timers: false }); }
  get state() { return JSON.parse(this.text!) as RoomSnapshot; }
  /** 포커의 칩 */
  get chips() { return this.state.tables.poker.table as Chips; }
  chipsAt(seat: number) { const s = this.state.seats[seat]!; return this.chips.players[s.kind === 'ai' ? s.bot.id : s.member]; }
  get boughtIn() { return this.state.seats.reduce((a, _, i) => a + this.chipsAt(i).boughtIn, 0); }
  open(game: Game = 'holdem', levels: Level[] = ['low', 'mid', 'high'], stakes: Omit<Settings, 'variant'> = { small: 5, big: 10, buyIn: 1000 }, size = 6) { return this.play('poker', { variant: game, ...stakes }, size, levels); }
  async play(game: string, settings: object, size: number, levels: Level[] = ['low', 'mid', 'high']) {
    const link = await this.room.host.create({ roomId: 'r', name: '방장', game, settings, size, levels }); const p = new Player(this); await p.join(link); return { p, link };
  }
  /** 다음 알람까지 시간을 보낸다 */
  async tick() { const at = this.room.wakeTime(); if (at === null) return false; this.time = Math.max(this.time, at); await this.room.host.onWake(); return true; }
  async until(ok: () => boolean, max = 5000) { for (let i = 0; i < max; i++) { if (ok()) return; await this.tick(); } throw new Error('기다리던 일이 일어나지 않음'); }
}
export const easy = (p: Player): Action => { const L = p.view.legal!; return L.discard !== null ? { type: 'discard', cards: [] } : L.check ? { type: 'check' } : { type: 'call' }; };
