// 두 폰 사이의 줄 하나. 폰이 화면을 재워 연결이 끊겨도, 미리 맞춰 둔 예비 연결로 QR 없이 다시 잇는다.
import { parseNear, type NearMessage } from '../../contracts/index.ts';
import { policy } from '../../policy/index.ts';
import { codeOf, pack, sdpOf, unpack, type Code } from './code.ts';

const P = policy.near;
export type MakeRtc = () => RTCPeerConnection;
export const randomHex = (bytes: number) => [...crypto.getRandomValues(new Uint8Array(bytes))].map(x => x.toString(16).padStart(2, '0')).join('');
const settled = (pc: RTCPeerConnection) => new Promise<void>(done => { // 주소를 다 모을 때까지
  if (pc.iceGatheringState === 'complete') return done();
  const t = setTimeout(done, P.gatherMs); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); done(); } });
});
interface Line { pc: RTCPeerConnection; channel: RTCDataChannel; fast?: RTCDataChannel }
export interface CableEvents { message(m: NearMessage): void; /** 빠른 통로로 온 글. 사라지거나 순서가 바뀔 수 있다 */ fast(raw: string): void; up(): void; down(): void }

/** 부르는 쪽. 만들어 두면 상대가 언제 오든 받아 준다 */
export async function offerLine(make: MakeRtc, room: string, opened: (l: Line) => void): Promise<{ code: string; id: string; accept(a: Code): Promise<void>; close(): void }> {
  const pc = make(), channel = pc.createDataChannel('pf'), id = randomHex(4); channel.onopen = () => opened({ pc, channel });
  const offer = await pc.createOffer(); await pc.setLocalDescription(offer); await settled(pc); // 모으는 사이에 방을 닫으면 localDescription이 비어 있다
  return { id, code: pack(codeOf('offer', pc.localDescription?.sdp ?? offer.sdp!, id, room)), accept: async a => { await pc.setRemoteDescription({ type: 'answer', sdp: sdpOf(a) }); }, close: () => pc.close() };
}
/** 답하는 쪽. go를 부르기 전에는 움직이지 않는다. 답에 주소가 없어도, 부르는 쪽 주소를 아는 우리가 먼저 두드리면 이어진다 */
export async function answerLine(make: MakeRtc, offer: Code, opened: (l: Line) => void): Promise<{ code(): string; go(): Promise<void>; close(): void }> {
  const pc = make(); pc.ondatachannel = e => { const channel = e.channel; if (channel.readyState === 'open') opened({ pc, channel }); else channel.onopen = () => opened({ pc, channel }); };
  await pc.setRemoteDescription({ type: 'offer', sdp: sdpOf(offer) }); const answer = await pc.createAnswer();
  return { code: () => pack(codeOf('answer', pc.localDescription?.sdp ?? answer.sdp!, offer.id, offer.room)), go: async () => { await pc.setLocalDescription(answer); await settled(pc); }, close: () => pc.close() };
}

export class Cable {
  #make: MakeRtc; #room: string; #on: CableEvents; #patient: boolean;
  #live: Line | null = null; #up = false; #over = false;
  #heard = 0; #pinged = 0; #ticked = Date.now(); #trying = 0; #lost = 0; #checking = 0;
  #calls = new Map<string, Awaited<ReturnType<typeof offerLine>>>();                      // 내가 불러 두고 기다리는 예비
  #answers: Awaited<ReturnType<typeof answerLine>>[] = [];                                // 내가 깨어나면 쓸 예비
  /** patient: 상대가 사라져도 먼저 움직이지 않고 기다린다. 방장 쪽 */
  constructor(o: { make: MakeRtc; room: string; on: CableEvents; patient: boolean }) { this.#make = o.make; this.#room = o.room; this.#on = o.on; this.#patient = o.patient; }

  get up() { return this.#up; }
  use(line: Line) {
    if (this.#over) return line.pc.close();
    const old = this.#live; this.#live = line; this.#trying = 0; this.#checking = 0; this.#heard = Date.now();
    line.channel.onmessage = e => { if (this.#live === line) this.#hear(e.data as string); };
    // 실시간 게임의 장면은 늦느니 버리는 편이 낫다. 양쪽이 같은 번호로 만들어 두면 따로 알릴 것이 없다
    try { line.fast = line.pc.createDataChannel('live', { negotiated: true, id: 101, ordered: false, maxRetransmits: 0 }); line.fast.onmessage = e => { if (this.#live === line) { this.#heard = Date.now(); this.#on.fast(e.data as string); } }; } catch { /* 없으면 보통 통로로 보낸다 */ }
    line.channel.onclose = () => { if (this.#live === line) this.#drop(); };
    if (old && old !== line) old.pc.close(); if (this.#up) { this.#up = false; this.#on.down(); }
    this.#rise(); void this.#stock();
  }
  send(m: NearMessage) { const c = this.#live?.channel; if (c?.readyState !== 'open') return false; try { c.send(JSON.stringify(m)); return true; } catch { return false; } }
  /** 빠른 통로. 아직 안 열렸으면 보통 통로로 간다. 밀려 있으면 버린다 */
  sendFast(raw: string) {
    const l = this.#live, c = l?.fast?.readyState === 'open' ? l.fast : null; if (!l || (c ?? l.channel).bufferedAmount > policy.live.backlog) return;
    if (c) { try { c.send(raw); } catch { /* 다음 장면이 곧 간다 */ } } else this.send({ t: 'live', raw });
  }
  close() {
    this.#over = true; for (const l of [...this.#calls.values(), ...this.#answers]) l.close(); this.#calls.clear(); this.#answers = [];
    const live = this.#live; this.#live = null; this.#up = false; setTimeout(() => live?.pc.close(), 200); // 마지막 말이 나갈 틈
  }
  /** 250ms마다 불린다. 시계가 건너뛰었으면 폰이 이 화면을 재웠던 것이다 */
  tick(now = Date.now()) {
    if (this.#over) return; const gap = now - this.#ticked; this.#ticked = now;
    if (gap > P.sleptMs) { this.#heard = Math.max(this.#heard, now - P.quietMs + P.answerMs); this.#pinged = 0; this.#checking = now; }
    if (this.#live && now - this.#pinged >= P.pingMs) { this.#pinged = now; this.send({ t: 'ping' }); }
    const dead = !this.#live || this.#live.channel.readyState !== 'open' || this.#live.pc.connectionState === 'failed';
    if (this.#up && (dead || now - this.#heard > P.quietMs)) this.#drop();
    if (this.#up) return;
    if (this.#trying) { if (now - this.#trying > P.tryMs) { this.#trying = 0; this.#answers.shift()?.close(); } return; }
    const awake = !this.#checking || now - this.#checking > 30_000;
    // 잠들었던 쪽이 바로 다시 잇는다. 깨어 있던 친구는 한참 기다린 뒤에만, 예비 하나는 남기고 해 본다
    if (this.#answers.length && (!awake || (!this.#patient && now - this.#lost > P.tryMs * 2 && this.#answers.length > 1))) { this.#trying = now; void this.#answers[0].go().catch(() => { this.#trying = 1; }); }
  }
  #rise() { if (this.#up) return; this.#up = true; this.#on.up(); }
  #drop() { if (!this.#up) return; this.#up = false; this.#lost = Date.now(); this.#on.down(); }
  #hear(raw: string) {
    this.#heard = Date.now(); const m = parseNear(raw); if (!m) return;
    if (!this.#up) this.#rise(); // 저절로 되살아난 연결
    this.#checking = 0;
    if (m.t === 'ping') this.send({ t: 'pong' }); else if (m.t === 'line') void this.#match(m).catch(() => {}); else if (m.t !== 'pong') this.#on.message(m);
  }
  async #stock() {
    while (!this.#over && this.#up && this.#calls.size < P.spares) {
      const call = await offerLine(this.#make, this.#room, line => { this.#calls.delete(call.id); this.use(line); });
      if (this.#over || !this.send({ t: 'line', n: call.id, kind: 'offer', code: call.code })) return call.close();
      this.#calls.set(call.id, call);
    }
  }
  async #match(m: Extract<NearMessage, { t: 'line' }>) {
    const code = unpack(m.code); if (!code || code.kind !== m.kind || code.id !== m.n) return;
    if (m.kind === 'answer') return this.#calls.get(m.n)?.accept(code);
    const a = await answerLine(this.#make, code, line => { this.#answers = this.#answers.filter(x => x !== a); this.use(line); }); this.#answers.push(a);
    while (this.#answers.length > P.spares) this.#answers.shift()!.close();
    this.send({ t: 'line', n: m.n, kind: 'answer', code: a.code() });
  }
}
