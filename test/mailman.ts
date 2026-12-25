// 시험에서 쓰는 가짜 중계소. 진짜와 같은 MQTT 묶음을 읽고 쓰고, 바깥으로는 나가지 않는다.
export function mailman() {
  const subs = new Set<Sock>(), seen: string[] = []; let down = false;
  const str = (b: Uint8Array, i: number) => new TextDecoder().decode(b.subarray(i + 2, i + 2 + b[i] * 256 + b[i + 1]));
  class Sock {
    static OPEN = 1; binaryType = ''; topics = new Set<string>(); dead = false; url: string;
    onopen: (() => void) | null = null; onclose: (() => void) | null = null; onerror: (() => void) | null = null; onmessage: ((e: { data: ArrayBuffer }) => void) | null = null;
    constructor(url: string, _p?: string) { this.url = url; setTimeout(() => { if (down) this.fall(); else if (!this.dead) this.onopen?.(); }, 5); }
    fall() { if (this.dead) return; this.dead = true; subs.delete(this); this.onclose?.(); }
    /** 묶음을 일부러 둘로 쪼개 보낸다 */
    give(b: number[]) { for (const p of [b.slice(0, 3), b.slice(3)]) if (p.length) setTimeout(() => { if (!this.dead) this.onmessage?.({ data: Uint8Array.from(p).buffer }); }, 5); }
    send(b: Uint8Array) {
      if (this.dead || down) return; let i = 1, size = 0, k = 1; for (;; i++, k *= 128) { size += (b[i] & 127) * k; if (!(b[i] & 128)) { i++; break; } } if (b.length !== i + size) throw new Error('묶음 길이가 틀리다');
      const kind = b[0] >> 4, body = b.subarray(i);
      if (kind === 1) { if (str(body, 0) !== 'MQTT' || body[6] !== 4) throw new Error('첫인사가 틀리다'); subs.add(this); this.give([0x20, 2, 0, 0]); }
      else if (kind === 8) { this.topics.add(str(body, 2)); this.give([0x90, 3, body[0], body[1], 0]); }
      else if (kind === 12) this.give([0xd0, 0]);
      else if (kind === 3) { const t = str(body, 0); seen.push(t + ' ' + new TextDecoder().decode(body.subarray(2 + body[0] * 256 + body[1]))); for (const s of subs) if (s.url === this.url && s.topics.has(t)) s.give([...b]); }
    }
    close() { if (this.dead) return; this.dead = true; subs.delete(this); setTimeout(() => this.onclose?.(), 1); }
  }
  return { Socket: Sock as unknown as typeof WebSocket, seen, count: () => subs.size, set down(yes: boolean) { down = yes; if (yes) for (const s of [...subs]) s.fall(); } };
}

/** 중계소가 막힌 폰. 다른 주소로 가는 연결은 그대로 둔다 */
export const noMail = (real: typeof WebSocket): typeof WebSocket => { const m = mailman(); m.down = true; return new Proxy(real, { construct: (t, [url, p]) => /\/mqtt$/.test(String(url)) ? new m.Socket(url, p) : new t(url, p) }) as typeof WebSocket; };
