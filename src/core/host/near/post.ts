// 폰끼리 만나기 전에 쪽지를 전해 주는 우체통. 공개 MQTT 중계소 여러 곳에 함께 맡겨서 하나가 죽어도 된다.
// 쪽지는 잠근 채로만 맡기고(door.ts), 게임은 여기를 지나지 않는다. 못 받은 쪽지는 다시 오지 않으니 보내는 쪽이 되풀이한다.
export interface Post {
  say(topic: string, text: string): void;
  hear(topic: string, on: (text: string) => void): void;
  /** 폰이 화면을 재웠다 깨웠을 때. 끊긴 줄을 바로 다시 잇는다 */
  wake(): void;
  close(): void;
}
/** ready: 한 곳이라도 이어지면 true, 모두 끊기면 false */
export type OpenPost = (ready: (yes: boolean) => void) => Post;

const enc = new TextEncoder(), dec = new TextDecoder(), LIMIT = 65_536, BEAT_MS = 20_000, SLOW_MS = 8000;
const word = (s: string) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
function packet(head: number, body: number[]): Uint8Array<ArrayBuffer> { const size: number[] = []; let n = body.length; do { const d = n % 128; n = Math.floor(n / 128); size.push(n ? d | 128 : d); } while (n); return Uint8Array.from([head, ...size, ...body]); }
/** 온 것에서 다 온 묶음만 떼어 낸다 */
function* packets(box: { rest: Uint8Array }): Generator<{ kind: number; flags: number; body: Uint8Array }> {
  for (;;) {
    const b = box.rest; let size = 0, i = 1, k = 1; for (;; i++, k *= 128) { if (i >= b.length) return; if (i > 4) throw new Error('size'); size += (b[i] & 127) * k; if (!(b[i] & 128)) { i++; break; } }
    if (size > LIMIT) throw new Error('size'); if (b.length < i + size) return; box.rest = b.slice(i + size); yield { kind: b[0] >> 4, flags: b[0] & 15, body: b.slice(i, i + size) };
  }
}

export const brokers = (urls: readonly string[], Socket: () => typeof WebSocket = () => WebSocket): OpenPost => ready => {
  const ears = new Map<string, (text: string) => void>(); let over = false, was: boolean | null = null, turn = 0;
  const tell = () => { const now = lines.some(l => l.on); if (now !== was && !over) { was = now; ready(now); } };
  const lines = urls.map(url => {
    let ws: WebSocket | null = null, wait = 1000, timer: ReturnType<typeof setTimeout> | undefined, beat: ReturnType<typeof setInterval> | undefined, heard = 0;
    const self = { on: false, send(p: Uint8Array<ArrayBuffer>) { if (self.on) try { ws!.send(p); } catch { /* 곧 끊긴 것으로 안다 */ } }, ask(topic: string) { self.send(packet(0x82, [0, (++turn % 255) + 1, ...word(topic), 0])); }, open, stop };
    function stop() { clearTimeout(timer); clearInterval(beat); const old = ws; ws = null; self.on = false; try { old?.close(); } catch { /* 이미 닫힘 */ } }
    function lost(me: WebSocket) { if (ws !== me) return; stop(); tell(); if (!over) { timer = setTimeout(open, wait); wait = Math.min(wait * 2, 15_000); } }
    function open() {
      stop(); if (over) return; let me: WebSocket; try { me = ws = new (Socket())(url, 'mqtt'); } catch { was ??= false; return ready(was); }
      me.binaryType = 'arraybuffer'; const box = { rest: new Uint8Array() as Uint8Array }; timer = setTimeout(() => lost(me), SLOW_MS);
      me.onopen = () => me.send(packet(0x10, [...word('MQTT'), 4, 2, 0, 60, ...word('pgf' + [...crypto.getRandomValues(new Uint8Array(8))].map(x => x.toString(16).padStart(2, '0')).join(''))]));
      me.onclose = me.onerror = () => lost(me);
      me.onmessage = e => {
        if (ws !== me) return; heard = Date.now(); const more = new Uint8Array(e.data as ArrayBuffer), all = new Uint8Array(box.rest.length + more.length); all.set(box.rest); all.set(more, box.rest.length); box.rest = all;
        try {
          for (const p of packets(box)) {
            if (p.kind === 2) {
              if (p.body[1] !== 0) return lost(me);
              clearTimeout(timer); self.on = true; wait = 1000; for (const t of ears.keys()) self.ask(t);
              beat = setInterval(() => { if (Date.now() - heard > BEAT_MS * 2.5) lost(me); else self.send(packet(0xc0, [])); }, BEAT_MS); tell();
            } else if (p.kind === 3) { const n = p.body[0] * 256 + p.body[1], at = 2 + n + (p.flags & 6 ? 2 : 0); ears.get(dec.decode(p.body.subarray(2, 2 + n)))?.(dec.decode(p.body.subarray(at))); }
          }
        } catch { lost(me); }
      };
    }
    return self;
  });
  for (const l of lines) l.open();
  return {
    say: (topic, text) => { for (const l of lines) l.send(packet(0x30, [...word(topic), ...enc.encode(text)])); },
    hear: (topic, on) => { ears.set(topic, on); for (const l of lines) l.ask(topic); },
    wake: () => { for (const l of lines) if (!l.on) l.open(); else l.send(packet(0xc0, [])); },
    close: () => { over = true; for (const l of lines) l.stop(); },
  };
};
