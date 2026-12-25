// 한 기기 안에서만 도는 어댑터. 혼자 할 때와 자동 시험에 쓴다.
import { parseLive, parseSign, type CloseReason, type Games, type LiveDown, type Random, type ServerMessage, type SignDown } from '../contracts/index.ts';
import type { ConnId, ConnTag, RoomAdapter, RoomHost } from './adapter.ts';
import { LiveRunner } from './live.ts';
import { SignRelay } from './signs.ts';
import { runRoom, secureRandom } from './runtime.ts';

/** 저장할 곳. 브라우저의 localStorage처럼 문자열을 넣고 꺼낼 수 있으면 된다 */
export interface Shelf { get(): string | null; set(text: string | null): void }
export interface MemoryOptions { games: Games; shelf?: Shelf; random?: Random; now?: () => number; timers?: boolean; liveTimers?: boolean;
  /** 실시간 게임의 시계. 방의 시계가 잠든 시간을 빼는 환경에서는 진짜 시계를 준다 */
  liveNow?: () => number }
export interface LocalConn { send(raw: string): Promise<void>; close(): Promise<void> }

export function memoryRoom(o: MemoryOptions) {
  let text: string | null = null, timer: ReturnType<typeof setTimeout> | undefined, count = 0, wake: number | null = null;
  const shelf = o.shelf ?? { get: () => text, set: t => { text = t; } }, now = o.now ?? Date.now;
  const conns = new Map<ConnId, { tag: ConnTag | null; receive: (m: ServerMessage) => void; closed: (r: CloseReason) => void; live: (m: LiveDown | SignDown) => void }>();
  const members = () => [...new Set([...conns.values()].flatMap(c => c.tag && !c.tag.held ? [c.tag.member] : []))];
  const live = new LiveRunner({ games: o.games, now: o.liveNow ?? now, random: o.random ?? secureRandom, members, finish: (round, outcome) => void host.finish(round, outcome).catch(e => console.error('live', e)),
    send: (member, m) => { for (const c of conns.values()) if (c.tag?.member === member && !c.tag.held) c.live(m); } });
  const signs = new SignRelay({ games: o.games, now: o.liveNow ?? now, random: o.random ?? secureRandom, members, send: (member, m) => { for (const c of conns.values()) if (c.tag?.member === member && !c.tag.held) c.live(m); } });
  let loop: ReturnType<typeof setInterval> | undefined;
  const turnLoop = () => { if (o.timers === false && !o.liveTimers) return; if (live.running && !loop) loop = setInterval(() => live.advance(), 16); else if (!live.running) { clearInterval(loop); loop = undefined; } };
  const adapter: RoomAdapter = {
    send: (conn, m) => conns.get(conn)?.receive(structuredClone(m)),
    close: (conn, reason) => { const c = conns.get(conn); conns.delete(conn); c?.closed(reason); },
    connections: () => [...conns].map(([conn, c]) => ({ conn, tag: c.tag })),
    setTag: (conn, tag) => { const c = conns.get(conn); if (c) c.tag = tag; },
    load: async () => { const t = shelf.get(); return t ? JSON.parse(t) : null; },
    commit: async next => shelf.set(JSON.stringify(next)),
    destroy: async () => shelf.set(null),
    now, random: o.random ?? secureRandom,
    changed: r => { live.sync(r); signs.sync(r); turnLoop(); },
    wakeAt: async at => {
      wake = at; if (o.timers === false) return;
      clearTimeout(timer); if (at !== null) timer = setTimeout(() => void host.onWake(), Math.max(0, at - now()));
    },
  };
  const host: RoomHost = runRoom(adapter, o.games);
  return {
    host, wakeTime: () => wake,
    /** 시험에서 시간을 보낸 뒤 부른다. 보통은 타이머가 부른다 */
    advance: () => live.advance(), pause: (yes: boolean) => live.pause(yes),
    connect(receive: (m: ServerMessage) => void, closed: (r: CloseReason) => void = () => {}, onLive: (m: LiveDown | SignDown) => void = receive): LocalConn {
      const conn = `c${++count}`; conns.set(conn, { tag: null, receive, closed, live: onLive }); void host.onOpen(conn);
      return { send: async raw => { const m = parseLive(raw), s = m ? null : parseSign(raw); if (!m && !s) return host.onMessage(conn, raw); const tag = conns.get(conn)?.tag; if (!tag || tag.held) return; if (m) live.hear(tag.member, m); else signs.hear(tag.member, s!); }, close: async () => { await host.onClose(conn); conns.delete(conn); } };
    },
    stop: () => { clearTimeout(timer); clearInterval(loop); },
  };
}
