// Cloudflare 어댑터. 이 폴더 밖에는 Cloudflare 코드가 없다.
// 방 하나가 Durable Object 하나이고, WebSocket, 저장소, Alarm을 RoomAdapter 모양으로 이어 준다. 어떤 게임을 담을지는 app/worker.ts가 정한다.
import { DurableObject } from 'cloudflare:workers';
import { createRoomRequest, type Games } from '../../contracts/index.ts';
import type { ConnTag, RoomAdapter, RoomHost } from '../adapter.ts';
import { newRoomId, runRoom, secureRandom } from '../runtime.ts';
import { doorOf, mayCreate, smallBody, type DoorEnv } from './door.ts';

interface RoomStub extends Rpc.DurableObjectBranded { create(o: CreateOptions): Promise<{ member: string; secret: string }>; fetch(req: Request): Promise<Response> }
export interface Env extends DoorEnv { ROOMS: DurableObjectNamespace<RoomStub>; ASSETS: Fetcher }
interface Label { conn: string; tag: ConnTag | null }
type CreateOptions = Parameters<RoomHost['create']>[0];

export const roomClass = (games: Games) => class Room extends DurableObject<Env> {
  #host: RoomHost;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const label = (ws: WebSocket) => ws.deserializeAttachment() as Label, find = (conn: string) => ctx.getWebSockets().find(ws => label(ws).conn === conn);
    const adapter: RoomAdapter = {
      send: (conn, m) => { try { find(conn)?.send(JSON.stringify(m)); } catch { /* 막 끊긴 연결 */ } },
      close: (conn, reason) => { const ws = find(conn); try { ws?.send(JSON.stringify({ type: 'closed', reason })); ws?.close(1000, reason); } catch { /* 이미 끊김 */ } },
      connections: () => ctx.getWebSockets().filter(ws => ws.readyState === WebSocket.OPEN).map(ws => ({ conn: label(ws).conn, tag: label(ws).tag })),
      setTag: (conn, tag) => { find(conn)?.serializeAttachment({ conn, tag } satisfies Label); }, // 방이 잠들어도 연결에 붙어 남는다
      load: async () => (await ctx.storage.get('room')) ?? null,
      commit: next => ctx.storage.put('room', next),
      destroy: () => ctx.storage.deleteAll(),
      now: () => Date.now(), random: secureRandom,
      wakeAt: at => at === null ? ctx.storage.deleteAlarm() : ctx.storage.setAlarm(at),
    };
    this.#host = runRoom(adapter, games);
  }
  create(o: CreateOptions) { return this.#host.create(o); }
  async fetch(): Promise<Response> {
    if (!await this.#host.exists()) return new Response('no room', { status: 404 }); // 없는 방에는 아무것도 저장하지 않는다
    const { 0: client, 1: server } = new WebSocketPair();
    const conn = crypto.randomUUID(); this.ctx.acceptWebSocket(server); server.serializeAttachment({ conn, tag: null } satisfies Label);
    await this.#host.onOpen(conn);
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > 4096) { ws.close(1009, 'too big'); return; }
    await this.#host.onMessage((ws.deserializeAttachment() as Label).conn, raw);
  }
  async webSocketClose(ws: WebSocket) { await this.#host.onClose((ws.deserializeAttachment() as Label).conn); }
  async webSocketError(ws: WebSocket) { await this.#host.onClose((ws.deserializeAttachment() as Label).conn); }
  async alarm() { await this.#host.onWake(); }
};

export const roomServer = {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url), ws = url.pathname.match(/^\/ws\/([0-9a-f]{32})$/);
    if (url.pathname === '/api/info') return Response.json({ rooms: doorOf(env) });
    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      if (req.headers.get('origin') !== url.origin) return new Response('bad origin', { status: 403 });
      if (doorOf(env) === 'closed') return new Response('ROOM_KEY is not set', { status: 503 });
      if (!smallBody(req.headers)) return new Response('too big', { status: 413 });
      const body = createRoomRequest.safeParse(await req.json().catch(() => null)); if (!body.success) return new Response('bad request', { status: 400 });
      if (!await mayCreate(env, body.data.key)) return new Response('bad key', { status: 403 });
      const roomId = newRoomId(), { name, game, settings, size, levels } = body.data;
      return Response.json({ roomId, link: await env.ROOMS.getByName(roomId).create({ roomId, name, game, settings, size, levels }) }, { headers: { 'cache-control': 'no-store' } });
    }
    if (ws) {
      if (req.headers.get('upgrade') !== 'websocket') return new Response('websocket only', { status: 426 });
      if (req.headers.get('origin') !== url.origin) return new Response('bad origin', { status: 403 });
      return env.ROOMS.getByName(ws[1]).fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
