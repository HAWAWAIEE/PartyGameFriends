// 링크 하나로 누구나 들어오는 문. 친구가 연결 정보를 잠가서 우체통에 넣으면, 방장 화면이 알아서 답한다. 방장은 아무것도 안 해도 된다.
// 열쇠는 링크의 # 뒤에만 있고 우체통에는 가지 않는다. 그래서 중계소는 누가 어디서 잇는지 읽을 수 없고, 바꿔치기도 못 한다.
import { policy } from '../../policy/index.ts';
import { sha256 } from '../sha256.ts';
import { answerLine, offerLine, randomHex, type MakeRtc } from './cable.ts';
import { unpack } from './code.ts';
import type { OpenPost, Post } from './post.ts';

const P = policy.near, enc = new TextEncoder(), dec = new TextDecoder();
type Line = Parameters<Parameters<typeof offerLine>[2]>[0];
export interface Ticket { room: string; key: string }
const unhex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], x => parseInt(x, 16)), hex = (b: Uint8Array) => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const to64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, ''), from64 = (s: string) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };

/** 방 4, 열쇠 16바이트. QR이 듬성듬성해서 폰 카메라로 잘 찍힌다 */
export const newKey = () => randomHex(16), writeTicket = (t: Ticket) => to64(unhex(t.room + t.key));
export function readTicket(s: string): Ticket | null { if (!/^[\w-]{27}$/.test(s)) return null; try { const h = hex(from64(s)); return { room: h.slice(0, 8), key: h.slice(8) }; } catch { return null; } }

function hmac(key: Uint8Array, data: Uint8Array) { const k = new Uint8Array(64); k.set(key); return sha256(join(k.map(x => x ^ 0x5c), sha256(join(k.map(x => x ^ 0x36), data)))); }
const part = (key: string, what: string) => hmac(unhex(key), enc.encode(what));
/** 받은 파일로 연 페이지에는 crypto.subtle이 없어서, HMAC-SHA256으로 만든 흐름으로 잠그고 표를 붙인다 */
const mix = (key: Uint8Array, nonce: Uint8Array, data: Uint8Array) => { const out = data.slice(); for (let i = 0, pad: Uint8Array = new Uint8Array(); i < out.length; i++) { if (i % 32 === 0) pad = hmac(key, join(nonce, Uint8Array.of(i >> 13, (i >> 5) & 255))); out[i] ^= pad[i % 32]; } return out; };
export function lock(key: string, text: string): string { const nonce = crypto.getRandomValues(new Uint8Array(12)), body = join(nonce, mix(part(key, 'lock'), nonce, enc.encode(text))); return to64(join(body, hmac(part(key, 'mark'), body).subarray(0, 16))); }
export function unlock(key: string, text: string): string | null {
  try {
    if (!/^[\w-]{40,4000}$/.test(text)) return null; const all = from64(text), body = all.slice(0, -16), mark = hmac(part(key, 'mark'), body); let off = 0; for (let i = 0; i < 16; i++) off |= mark[i] ^ all[body.length + i];
    return off ? null : dec.decode(mix(part(key, 'lock'), body.slice(0, 12), body.slice(12)));
  } catch { return null; }
}
/** 쪽지를 넣는 칸의 이름. 열쇠를 모르면 어느 방 것인지 알 수 없다 */
const slot = (key: string, whose: string) => 'pgf/' + hex(part(key, 'slot ' + whose)).slice(0, 32);

/** 방장의 문. 같은 부탁이 여러 번, 여러 중계소로 와도 한 번만 받고 같은 답을 다시 준다 */
export function hostDoor(o: { open: OpenPost; ticket: Ticket; make: MakeRtc; opened(l: Line): void; ready(yes: boolean): void }) {
  const { room, key } = o.ticket, answers = new Map<string, string | null>(), waiting = new Set<{ close(): void }>(); let over = false;
  const post: Post = o.open(o.ready);
  post.hear(slot(key, 'host'), text => {
    const code = unlock(key, text), offer = code && unpack(code); if (over || !offer || offer.kind !== 'offer' || offer.room !== room) return;
    const back = (a: string) => post.say(slot(key, offer.id), lock(key, a));
    if (answers.has(offer.id)) { const a = answers.get(offer.id); if (a) back(a); return; }
    if (waiting.size >= P.knocks) return; answers.set(offer.id, null); if (answers.size > 100) answers.delete(answers.keys().next().value!);
    void (async () => {
      const line = await answerLine(o.make, offer, l => { waiting.delete(line); clearTimeout(late); if (over) l.pc.close(); else o.opened(l); }), late = setTimeout(() => { if (waiting.delete(line)) line.close(); }, P.meetMs * 2);
      waiting.add(line); await line.go(); if (over) return line.close(); const a = line.code(); answers.set(offer.id, a); back(a);
    })().catch(() => { answers.delete(offer.id); });
  });
  return { wake: () => post.wake(), close: () => { over = true; post.close(); for (const l of waiting) l.close(); } };
}

/** 친구의 문. knock을 부르면 이어질 때까지 두드리고, rest를 부르면 멈춘다 */
export function guestDoor(o: { open: OpenPost; ticket: Ticket; make: MakeRtc; opened(l: Line): void }) {
  const { room, key } = o.ticket; let post: Post | null = null, call: Awaited<ReturnType<typeof offerLine>> | null = null, turn = 0, said = 0, met = 0;
  const drop = () => { turn++; call?.close(); call = null; met = 0; };
  async function fresh() {
    drop(); const mine = turn, box = { call: null as typeof call }; met = -1;
    box.call = await offerLine(o.make, room, l => { if (mine !== turn) return l.pc.close(); call = null; o.opened(l); });
    if (mine !== turn || !post) return box.call.close(); call = box.call; said = 0; met = 0;
    post.hear(slot(key, call.id), text => { const code = unlock(key, text), a = code && unpack(code); if (mine !== turn || met || !a || a.kind !== 'answer' || a.id !== call?.id) return; met = Date.now(); void call.accept(a).catch(() => { met = Date.now(); }); });
    push();
  }
  const push = () => { if (!call || !post) return; said = Date.now(); post.say(slot(key, 'host'), lock(key, call.code)); };
  return {
    get busy() { return post !== null; },
    knock() { if (post) return; post = o.open(yes => { if (yes) push(); }); void fresh().catch(() => { met = Date.now(); }); },
    tick(now = Date.now()) { if (!post || met === -1) return; if (met && now - met > P.meetMs) void fresh().catch(() => { met = Date.now(); }); else if (!met && now - said > P.knockMs) push(); },
    wake: () => post?.wake(),
    rest() { if (!post) return; const old = post; post = null; const c = call; call = null; turn++; c?.close(); old.close(); },
  };
}
