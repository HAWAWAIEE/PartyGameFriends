// 폰에 받은 파일로 연 페이지에서는 브라우저가 crypto.subtle을 주지 않는다. 그때만 쓰는 SHA-256.
const K: number[] = [], H0: number[] = [];
for (let n = 2; K.length < 64; n++) { let prime = true; for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; } if (!prime) continue; const part = (x: number) => ((x - Math.floor(x)) * 2 ** 32) >>> 0; if (H0.length < 8) H0.push(part(Math.sqrt(n))); K.push(part(Math.cbrt(n))); }
const turn = (x: number, n: number) => (x >>> n) | (x << (32 - n));
export function sha256(data: Uint8Array): Uint8Array {
  const size = Math.ceil((data.length + 9) / 64) * 64, b = new Uint8Array(size), v = new DataView(b.buffer), h = [...H0], w = new Uint32Array(64);
  b.set(data); b[data.length] = 0x80; v.setUint32(size - 8, Math.floor(data.length / 2 ** 29)); v.setUint32(size - 4, (data.length * 8) >>> 0);
  for (let at = 0; at < size; at += 64) {
    for (let i = 0; i < 64; i++) w[i] = i < 16 ? v.getUint32(at + i * 4) : (w[i - 16] + (turn(w[i - 15], 7) ^ turn(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 7] + (turn(w[i - 2], 17) ^ turn(w[i - 2], 19) ^ (w[i - 2] >>> 10))) >>> 0;
    let [a, c, d, e, f, g, x, y] = h;
    for (let i = 0; i < 64; i++) {
      const t = (y + (turn(f, 6) ^ turn(f, 11) ^ turn(f, 25)) + ((f & g) ^ (~f & x)) + K[i] + w[i]) >>> 0, u = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & c) ^ (a & d) ^ (c & d))) >>> 0;
      y = x; x = g; g = f; f = (e + t) >>> 0; e = d; d = c; c = a; a = (t + u) >>> 0;
    }
    [a, c, d, e, f, g, x, y].forEach((n, i) => { h[i] = (h[i] + n) >>> 0; });
  }
  const out = new DataView(new ArrayBuffer(32)); h.forEach((n, i) => out.setUint32(i * 4, n)); return new Uint8Array(out.buffer);
}
