// 화면이 방과 이야기하는 통로. 혼자 할 때와 함께 할 때가 화면에서는 똑같이 보인다.
import { PROTOCOL, type ClientCommand, type CloseReason, type Games, type LiveUp, type RoomDoor, type RoomSetup, type ServerMessage, type SignUp } from '../contracts/index.ts';
import { memoryRoom, nearGuest, nearHost, readNearCode } from '../host/index.ts';
import { store } from '../screen/index.ts';
import { phone } from './phone.ts';

export interface Link { member: string; secret: string }
export interface Handlers { message(m: ServerMessage): void; closed(reason: CloseReason): void; online(yes: boolean): void }
export interface Channel { send(c: ClientCommand | LiveUp | SignUp): void; stop(): void }
/** 방장 기기에서 돌리는 방은, 이 화면이 가려지면 실시간 게임을 멈춘다 */
function pauseWhenHidden(pause: (yes: boolean) => void): () => void { const f = () => pause(document.hidden); document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }

const random = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
/** 이 브라우저의 열쇠. 초대는 처음 연 기기의 열쇠에 묶인다 */
export function deviceKey(): string { let k = store.get('device'); if (!k) { k = random(); store.set('device', k); } return k; }

// ---------- 혼자 하기 ----------
export const soloSaved = () => store.get('solo') !== null && store.json<Link>('soloLink') !== null;
export async function openSolo(games: Games, h: Handlers, fresh: RoomSetup | null): Promise<Channel> {
  if (fresh) store.set('solo', null);
  const room = memoryRoom({ games, shelf: { get: () => store.get('solo'), set: t => store.set('solo', t) } });
  if (fresh) store.set('soloLink', JSON.stringify(await room.host.create({ roomId: 'solo', ...fresh })));
  const conn = room.connect(h.message, h.closed), send = (c: ClientCommand | LiveUp | SignUp) => void conn.send(JSON.stringify(c)), shown = pauseWhenHidden(room.pause);
  send({ type: 'join', v: PROTOCOL, ...store.json<Link>('soloLink')!, device: deviceKey() });
  return { send, stop: () => { shown(); room.stop(); } };
}

// ---------- 같은 와이파이 방 ----------
/** 화면이 살아 있는 동안 브라우저가 이 페이지를 재우지 않도록 부탁한다. 안 들어줘도 괜찮다 */
const stayAwake = () => { try { void navigator.locks.request('stay-awake', () => new Promise(() => {})); } catch { /* 없는 브라우저 */ } };
export const nearSaved = () => store.get('near') !== null && store.json('nearLink') !== null;
export const forgetNear = () => store.set('near', null);
export interface NearRoom extends Channel { call(): Promise<string>; answer(code: string): Promise<'ok' | 'old' | 'bad'> }
export async function openNear(games: Games, h: Handlers, fresh: RoomSetup | null, arrived: () => void): Promise<NearRoom> {
  const r = await nearHost({ phone, games, shelf: { get: () => store.get('near'), set: t => store.set('near', t) }, device: deviceKey(), fresh, saved: store.json<{ link: Link; room: string }>('nearLink'), message: h.message, closed: h.closed, arrived });
  if (fresh) store.set('nearLink', JSON.stringify({ link: r.link, room: r.room })); stayAwake(); const shown = pauseWhenHidden(r.pause);
  return { ...r, stop: () => { shown(); r.stop(); } };
}
/** 방장 폰의 서버가 내준 화면이면 방 번호만 적혀 있다 */
export const byPhone = (code: string) => /^[0-9a-f]{8}$/.test(code);
const roomOf = (code: string) => byPhone(code) ? code : readNearCode(code)?.room;
/** code: 방장의 QR에 든 글. 우리 것이 아니면 null */
export async function joinNear(h: Handlers, code: string, name: string): Promise<(Channel & { answer: string }) | null> {
  const room = roomOf(code); if (!room) return null;
  const g = await nearGuest({ offer: byPhone(code) ? { url: `ws://${location.host}/play` } : code, name, device: deviceKey(), pass: store.json<Link>(`near.${room}`), seated: p => store.set(`near.${room}`, JSON.stringify(p)), message: h.message, closed: h.closed, online: h.online, full: () => h.message({ type: 'error', code: 'FULL' }) });
  if (g) stayAwake(); return g;
}
/** 전에 들어갔던 방의 QR인지. 그러면 이름을 다시 묻지 않는다 */
export const knowsNear = (code: string) => { const room = roomOf(code); return !!room && store.get(`near.${room}`) !== null; };

// ---------- 친구 방 ----------
export function openRoom(roomId: string, link: Link, h: Handlers): Channel {
  let ws: WebSocket | null = null, stopped = false, tries = 0, timer: ReturnType<typeof setTimeout> | undefined;
  const go = () => {
    clearTimeout(timer); if (stopped || ws) return;
    const me = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${roomId}`);
    me.onopen = () => { tries = 0; me.send(JSON.stringify({ type: 'join', v: PROTOCOL, ...link, device: deviceKey() } satisfies ClientCommand)); h.online(true); };
    me.onmessage = e => { const m = JSON.parse(e.data as string) as ServerMessage; if (m.type === 'closed') { stopped = true; h.closed(m.reason); } else h.message(m); };
    me.onclose = () => { if (ws === me) ws = null; if (stopped) return; h.online(false); timer = setTimeout(go, Math.min(8000, 500 * 2 ** tries++)); };
  };
  const wake = () => { if (document.visibilityState === 'visible') { tries = 0; go(); } };
  document.addEventListener('visibilitychange', wake); addEventListener('online', wake); go();
  return {
    // 멀리 있는 방에는 손짓을 보내지 않는다. 메시지 수를 아끼는 편이 낫다
    send: c => { if (c.type !== 'sign' && ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(c)); },
    stop: () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', wake); removeEventListener('online', wake); ws?.close(); },
  };
}
export async function createRoom(o: RoomSetup & { key?: string }): Promise<{ roomId: string; link: Link } | 'BAD_KEY' | 'FAILED'> {
  try {
    const r = await fetch('/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) });
    if (r.status === 403) return 'BAD_KEY'; if (!r.ok) return 'FAILED';
    return await r.json() as { roomId: string; link: Link };
  } catch { return 'FAILED'; }
}
/** 이 페이지가 방 서버와 함께 올라와 있는지. 아니면 멀리 있는 친구와 하기를 잠근다 */
export async function serverInfo(): Promise<{ rooms: RoomDoor } | null> {
  try { const r = await fetch('/api/info'); return r.ok && r.headers.get('content-type')?.includes('json') ? await r.json() as { rooms: RoomDoor } : null; } catch { return null; }
}
