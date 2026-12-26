// 같은 와이파이의 폰끼리 직접 잇는 방. 방장의 화면이 방을 돌리고, 친구는 그 화면에 바로 붙는다. 중간에 서버가 없다.
// 방의 규칙과 메시지는 다른 접속 방식과 똑같다. WebRTC는 이 폴더 안에만 있다.
import { parseCommand, PROTOCOL, type ClientCommand, type CloseReason, type Games, type Pass, type LiveDown, type LiveUp, type SignDown, type SignUp, type RoomSetup, type ServerMessage } from '../../contracts/index.ts';
import { policy } from '../../policy/index.ts';
import { memoryRoom, type LocalConn, type Shelf } from '../memory.ts';
import { answerLine, Cable, offerLine, randomHex, type CableEvents, type MakeRtc } from './cable.ts';
import { unpack } from './code.ts';
import { phoneWire, webWire, type Phone, type Plug } from './wire.ts';

export type { MakeRtc } from './cable.ts';
export type { Phone } from './wire.ts';
export { unpack as readNearCode } from './code.ts';
const P = policy.near;
/** 같은 와이파이 안에서만 잇는다. 바깥 서버에 물어보지 않는다 */
const browserRtc: MakeRtc = () => new RTCPeerConnection({ iceServers: [] });
/** 화면이 뒤로 가도 느려지지 않는 째깍이. 일반 타이머는 뒤로 간 화면에서 1초에 한 번, 나중에는 1분에 한 번만 울린다 */
function ticker(f: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${P.tickMs})`], { type: 'text/javascript' })), w = new Worker(url); w.onmessage = f; URL.revokeObjectURL(url);
    const slow = setInterval(f, 1000); return () => { w.terminate(); clearInterval(slow); };
  } catch { const t = setInterval(f, P.tickMs); return () => clearInterval(t); }
}

export interface NearHost {
  link: Pass; room: string;
  send(c: ClientCommand | LiveUp | SignUp): void;
  /** 화면이 가려지거나 돌아왔을 때. 실시간 게임이 멈췄다 이어진다 */
  pause(yes: boolean): void;
  /** 친구 하나를 부를 QR의 내용 */
  call(): Promise<string>;
  /** 친구 화면에서 읽은 답. old는 이미 지나간 QR에 대한 답 */
  answer(code: string): Promise<'ok' | 'old' | 'bad'>;
  tick(): void; stop(): void;
}
interface HostOptions {
  games: Games; shelf: Shelf; device: string; make?: MakeRtc; tick?: (f: () => void) => () => void;
  /** 앱으로 켰을 때, 이 폰이 여는 서버 */
  phone?: Phone | null;
  /** 새로 만들기. 없으면 저장된 방을 link로 이어 연다 */
  fresh: RoomSetup | null; saved: { link: Pass; room: string } | null;
  message(m: ServerMessage): void; closed(r: CloseReason): void; arrived(): void;
}
export async function nearHost(o: HostOptions): Promise<NearHost> {
  const make = o.make ?? browserRtc; let slept = 0, last = Date.now();
  /** 이 화면이 잠들어 있던 시간은 셈에서 뺀다. 깨어나자마자 남의 차례가 시간 초과로 접히지 않게 */
  const now = () => { const t = Date.now(), gap = t - last; if (gap > P.sleptMs) slept += gap - P.tickMs; last = t; return t - slept; };
  if (o.fresh) o.shelf.set(null);
  const table = memoryRoom({ games: o.games, shelf: o.shelf, timers: false, liveTimers: true, now, liveNow: Date.now }), room = o.saved?.room ?? randomHex(4);
  const link = o.fresh ? await table.host.create({ roomId: room, ...o.fresh }) : o.saved!.link;
  const guests = new Set<{ cable: Plug; conn: LocalConn | null; member: string | null }>(), asked: { name: string; give(p: Pass | null): void }[] = [];
  const calls = new Map<string, Awaited<ReturnType<typeof offerLine>>>(); // 메신저로 보낸 초대는 답이 늦게 온다. 여러 장을 함께 기다린다
  let waking = false, over = false;
  const fail = (e: unknown) => console.error('near room', e);

  const self = table.connect(m => {
    const wait = asked[0]; // 친구에게 줄 초대는 방장의 이름으로 만들고, 화면에는 알리지 않는다
    if (wait && m.type === 'invited' && m.name === wait.name) { asked.shift(); wait.give({ member: m.member, secret: m.secret }); return; }
    if (wait && m.type === 'error' && m.code === 'FULL') { asked.shift(); wait.give(null); return; }
    o.message(m);
  }, o.closed);
  const send = (c: ClientCommand | LiveUp | SignUp) => { void self.send(JSON.stringify(c)).catch(fail); };
  const invite = (name: string) => new Promise<Pass | null>(give => { asked.push({ name, give }); send({ type: 'host', action: { do: 'invite', name } }); });

  function greet<T extends Plug>(plug: (on: CableEvents) => T): { cable: T; gone(): void } {
    const g: { cable: Plug; conn: LocalConn | null; member: string | null } = { cable: undefined!, conn: null, member: null };
    const leave = () => { const c = g.conn; g.conn = null; if (c) void c.close().catch(fail); };
    const cable = plug({
      up: () => { leave(); const conn: LocalConn = table.connect(m => { g.cable.send({ t: 'show', raw: JSON.stringify(m) }); }, reason => {
        if (g.conn !== conn) return; g.conn = null; g.cable.send({ t: 'show', raw: JSON.stringify({ type: 'closed', reason } satisfies ServerMessage) }); g.cable.close(); guests.delete(g);
      }, m => g.cable.sendFast(JSON.stringify(m))); g.conn = conn; },
      down: leave, fast: raw => { void g.conn?.send(raw).catch(fail); },
      message: m => {
        if (m.t === 'hello' && m.v !== PROTOCOL) g.cable.send({ t: 'show', raw: JSON.stringify({ type: 'error', code: 'OLD_APP' } satisfies ServerMessage) });
        else if (m.t === 'hello') void invite(m.name).then(p => { g.cable.send(p ? { t: 'seat', pass: p } : { t: 'full' }); });
        else if (m.t === 'live') void g.conn?.send(m.raw).catch(fail);
        else if (m.t === 'do') {
          const c = parseCommand(m.raw); if (c.ok && c.value.type === 'join') { const { member } = c.value; g.member = member; for (const x of guests) if (x !== g && x.member === member) { guests.delete(x); const old = x.conn; x.conn = null; x.cable.close(); if (old) void old.close().catch(fail); } }
          void g.conn?.send(m.raw).catch(fail);
        }
      },
    });
    g.cable = cable; guests.add(g); return { cable, gone: () => guests.delete(g) };
  }
  const welcome = (line: Parameters<Cable['use']>[0]) => { greet(on => new Cable({ make, room, patient: true, on })).cable.use(line); o.arrived(); };
  /** 앱의 서버로 들어온 친구들. 줄이 끊기면 지우고, 돌아오면 새 줄로 같은 자리에 앉는다 */
  const wires = new Map<number, ReturnType<typeof phoneWire>>();
  if (o.phone) { const phone = o.phone; phone.open(room, {
    up: id => { let events: CableEvents; const { cable, gone } = greet(on => { events = { ...on, down: () => { on.down(); gone(); wires.delete(id); } }; return phoneWire(phone, id, events); }); wires.set(id, cable); events!.up(); o.arrived(); },
    text: (id, raw) => wires.get(id)?.hear(raw), down: id => wires.get(id)?.down(),
  }); }
  const tick = () => {
    if (over) return; const t = now(); for (const g of guests) g.cable.tick();
    const at = table.wakeTime(); if (at !== null && at <= t && !waking) { waking = true; void table.host.onWake().catch(fail).finally(() => { waking = false; }); }
  };
  const quiet = (o.tick ?? ticker)(tick);
  send({ type: 'join', v: PROTOCOL, ...link, device: o.device });
  return {
    link, room, send, tick, pause: table.pause,
    call: async () => {
      const c = await offerLine(make, room, line => { calls.delete(c.id); welcome(line); }); calls.set(c.id, c);
      for (const old of calls.values()) { if (calls.size <= P.calls) break; calls.delete(old.id); old.close(); } return c.code;
    },
    answer: async text => { const a = unpack(text); if (!a || a.kind !== 'answer') return 'bad'; const c = calls.get(a.id); if (!c) return 'old'; try { await c.accept(a); return 'ok'; } catch { return 'old'; } },
    stop: () => { over = true; quiet(); o.phone?.stop(); for (const c of calls.values()) c.close(); for (const g of guests) g.cable.close(); table.stop(); },
  };
}

export interface NearGuest { answer: string; send(c: ClientCommand | LiveUp | SignUp): void; tick(): void; stop(): void }
interface GuestOptions {
  /** 방장의 QR에 든 글. 방장 폰의 서버에서 받은 화면이면 그 서버의 주소 */
  offer: string | { url: string; Socket?: () => typeof WebSocket }; name: string; device: string; pass: Pass | null; make?: MakeRtc; tick?: (f: () => void) => () => void;
  seated(p: Pass): void; message(m: ServerMessage): void; closed(r: CloseReason): void; online(yes: boolean): void; full(): void;
}
/** 방장의 QR이 우리 것이 아니면 null */
export async function nearGuest(o: GuestOptions): Promise<NearGuest | null> {
  const at = typeof o.offer === 'string' ? null : o.offer, offer = at ? null : unpack(o.offer as string); if (!at && offer?.kind !== 'offer') return null;
  const make = o.make ?? browserRtc; let pass = o.pass; const tell = (c: ClientCommand) => cable.send({ t: 'do', raw: JSON.stringify(c) });
  const enter = () => { if (pass) tell({ type: 'join', v: PROTOCOL, ...pass, device: o.device }); else cable.send({ t: 'hello', name: o.name, v: PROTOCOL }); };
  const events: CableEvents = {
    up: () => { o.online(true); enter(); }, down: () => o.online(false), fast: raw => o.message(JSON.parse(raw) as LiveDown | SignDown),
    message: m => {
      if (m.t === 'live') o.message(JSON.parse(m.raw) as LiveDown | SignDown); else if (m.t === 'seat') { pass = m.pass; o.seated(pass); enter(); } else if (m.t === 'full') o.full();
      else if (m.t === 'show') {
        const s = JSON.parse(m.raw) as ServerMessage;
        if (s.type === 'closed') { stop(); o.closed(s.reason); } else if (s.type === 'error' && s.code === 'BAD_INVITE' && pass) { pass = null; enter(); } else o.message(s);
      }
    },
  };
  const rtc = offer && new Cable({ make, room: offer.room, patient: false, on: events }), cable: Plug = rtc ?? webWire(at!.url, events, at!.Socket);
  const line = offer && await answerLine(make, offer, l => rtc!.use(l)); await line?.go(); if (at) cable.tick();
  const quiet = (o.tick ?? ticker)(() => cable.tick()), stop = () => { quiet(); cable.close(); };
  return { answer: line?.code() ?? '', send: c => { if (c.type === 'live' || c.type === 'sign') cable.sendFast(JSON.stringify(c)); else tell(c); }, tick: () => cable.tick(), stop: () => { stop(); if (!cable.up) line?.close(); } };
}
