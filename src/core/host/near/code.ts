// 연결 정보(SDP)에서 꼭 필요한 값만 뽑아 QR에 들어갈 만큼 짧게 만든다. 카드나 이름은 들어가지 않는다.
export interface Code { kind: 'offer' | 'answer'; id: string; room: string; ufrag: string; pwd: string; print: string; at: { host: string; port: number }[] }

const text = new TextEncoder(), plain = new TextDecoder();
const unhex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], x => parseInt(x, 16)), hex = (b: Uint8Array) => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const LOCAL = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/i;

export function codeOf(kind: Code['kind'], sdp: string, id: string, room: string): Code {
  const one = (k: string) => sdp.match(new RegExp(`^a=${k}:(.+?)\\s*$`, 'm'))?.[1] ?? '';
  const at = [...sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gim)].map(m => ({ host: m[1], port: +m[2] })).filter(c => !/^(127\.|::1$|fe80:)/i.test(c.host));
  return { kind, id, room, ufrag: one('ice-ufrag'), pwd: one('ice-pwd'), print: one('fingerprint').replace(/^sha-256 /i, '').replaceAll(':', '').toLowerCase(), at: at.slice(0, 4) };
}
export function sdpOf(c: Code): string {
  const lines = ['v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    ...c.at.map((x, i) => `a=candidate:${i + 1} 1 udp ${2122260223 - i * 256} ${x.host} ${x.port} typ host`),
    `a=ice-ufrag:${c.ufrag}`, `a=ice-pwd:${c.pwd}`, `a=fingerprint:sha-256 ${c.print.toUpperCase().match(/../g)!.join(':')}`, `a=setup:${c.kind === 'offer' ? 'actpass' : 'active'}`, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144'];
  return lines.join('\r\n') + '\r\n';
}
/** 첫 글자. 1과 2는 예전 PokerFriends가 썼다. 서로 다른 게임의 QR은 읽지 않게 바꿔 둔다 */
const OFFER = 3, ANSWER = 4;
/** 종류 1, id 4, 방 4, 지문 32, 길이+ufrag, 길이+pwd, 주소들(종류 4=IPv4, 1=폰이 가린 이름, 0=그 밖) */
export function pack(c: Code): string {
  const out: number[] = [c.kind === 'offer' ? OFFER : ANSWER, ...unhex(c.id), ...unhex(c.room), ...unhex(c.print)];
  for (const s of [c.ufrag, c.pwd]) { const b = text.encode(s); out.push(b.length, ...b); }
  for (const x of c.at) {
    const v4 = /^\d+(\.\d+){3}$/.test(x.host), local = x.host.match(LOCAL);
    if (v4) out.push(4, ...x.host.split('.').map(Number)); else if (local) out.push(1, ...unhex(local.slice(1).join(''))); else { const b = text.encode(x.host); out.push(0, b.length, ...b); }
    out.push(x.port >> 8, x.port & 255);
  }
  return btoa(String.fromCharCode(...out)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
/** 읽은 글이 우리 것이 아니면 null */
export function unpack(s: string): Code | null {
  try {
    if (!/^[\w-]{80,2000}$/.test(s)) return null;
    const b = Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0)); let i = 0;
    const take = (n: number) => { if (i + n > b.length) throw new Error('short'); return b.subarray(i, i += n); }, word = () => plain.decode(take(take(1)[0]));
    const kind = take(1)[0]; if (kind !== OFFER && kind !== ANSWER) return null;
    const c: Code = { kind: kind === OFFER ? 'offer' : 'answer', id: hex(take(4)), room: hex(take(4)), print: hex(take(32)), ufrag: word(), pwd: word(), at: [] };
    while (i < b.length) {
      const t = take(1)[0], h = t === 1 ? hex(take(16)) : '', host = t === 4 ? take(4).join('.') : t === 1 ? [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-') + '.local' : word(), [hi, lo] = take(2);
      if (!/^[\w.:-]{1,64}$/.test(host)) return null; c.at.push({ host, port: hi * 256 + lo });
    }
    return /^[\w+/]{4,64}$/.test(c.ufrag) && /^[\w+/]{16,256}$/.test(c.pwd) ? c : null; // 줄바꿈 같은 글자로 다른 설정을 끼워 넣지 못하게
  } catch { return null; }
}
