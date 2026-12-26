// 방장 폰이 서버일 때의 줄. 방장이 앱으로 켜면 앱이 와이파이 안에서 화면을 내주고 접속을 받아서, 친구는 QR 한 번으로 들어온다.
// 나르는 말은 폰끼리 바로 잇는 줄(cable.ts)과 같다. 그래서 방과 화면은 어느 쪽으로 왔는지 모른다.
import { parseNear, type NearMessage } from '../../contracts/index.ts';
import { policy } from '../../policy/index.ts';
import type { CableEvents } from './cable.ts';

const P = policy.near;
/** 방장 앱이 주는 서버. 번호는 접속마다 하나 */
export interface Phone {
  open(room: string, on: { up(id: number): void; text(id: number, raw: string): void; down(id: number): void }): void;
  /** fast: 밀려 있으면 버려도 되는 장면 */
  send(id: number, text: string, fast: boolean): void;
  close(id: number): void; stop(): void;
}
/** 방이 친구 하나와 이야기하는 데 필요한 것 */
export interface Plug { readonly up: boolean; send(m: NearMessage): boolean; sendFast(raw: string): void; tick(now?: number): void; close(): void }
function read(raw: string, on: CableEvents, pong: () => void) { const m = parseNear(raw); if (!m) return; if (m.t === 'ping') pong(); else if (m.t !== 'pong') on.message(m); }

/** 방장 쪽 줄 */
export function phoneWire(phone: Phone, id: number, on: CableEvents) {
  let up = true, heard = Date.now(), ticked = heard, pinged = 0; const say = (m: NearMessage, fast = false) => { if (!up) return false; phone.send(id, JSON.stringify(m), fast); return true; };
  const down = () => { if (!up) return; up = false; on.down(); };
  const plug: Plug & { hear(raw: string): void; down(): void } = {
    get up() { return up; }, send: m => say(m), sendFast: raw => { say({ t: 'live', raw }, true); }, down,
    hear: raw => { heard = Date.now(); if (up) read(raw, on, () => say({ t: 'pong' })); },
    tick: (now = Date.now()) => { if (!up) return; if (now - ticked > P.sleptMs) heard = now; ticked = now; if (now - pinged >= P.pingMs) { pinged = now; say({ t: 'ping' }); } if (now - heard > P.quietMs * 2) { phone.close(id); down(); } },
    close: () => { if (!up) return; up = false; phone.close(id); },
  };
  return plug;
}
/** 친구 쪽 줄. 끊기면 저절로 다시 붙는다 */
export function webWire(url: string, on: CableEvents, Socket: () => typeof WebSocket = () => WebSocket): Plug {
  let ws: WebSocket | null = null, up = false, over = false, heard = 0, ticked = Date.now(), pinged = 0, next = 0;
  const say = (m: NearMessage) => { if (!up || ws?.readyState !== 1) return false; try { ws.send(JSON.stringify(m)); return true; } catch { return false; } };
  const lost = (me: WebSocket | null) => { if (me !== ws) return; ws = null; next = Date.now() + 1000; try { me?.close(); } catch { /* 이미 닫힘 */ } if (up) { up = false; on.down(); } };
  function open() { heard = Date.now(); let me: WebSocket; try { me = ws = new (Socket())(url); } catch { next = Date.now() + 1000; return; } me.onopen = () => { if (ws !== me) return; heard = Date.now(); up = true; on.up(); }; me.onclose = me.onerror = () => lost(me); me.onmessage = e => { if (ws !== me) return; heard = Date.now(); read(e.data as string, on, () => say({ t: 'pong' })); }; }
  return {
    get up() { return up; }, send: say, sendFast: raw => { if ((ws?.bufferedAmount ?? 0) <= policy.live.backlog) say({ t: 'live', raw }); },
    tick: (now = Date.now()) => {
      if (over) return; if (now - ticked > P.sleptMs) { heard = Math.max(heard, now - P.quietMs + P.answerMs); pinged = 0; next = 0; } ticked = now;
      if (!ws) { if (now >= next) open(); return; } if (now - pinged >= P.pingMs) { pinged = now; say({ t: 'ping' }); } if (now - heard > P.quietMs) lost(ws);
    },
    close: () => { over = true; const old = ws; ws = null; up = false; setTimeout(() => { try { old?.close(); } catch { /* 이미 닫힘 */ } }, 200); },
  };
}
