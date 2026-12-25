// AI가 고민하는 손짓. 방이 알려 준 것이 아니라 화면이 지어낸 연출이라, AI가 무엇을 고를지에 대한 단서가 아니다.
// 같은 판, 같은 차례, 같은 자리면 모두의 화면에서 똑같이 움직인다.
import type { CardSign } from '../sign.ts';

export interface Musing { seat: number; zone: CardSign['z']; n: number; /** 있으면 이 카드만 흔든다 */ shake?: number }
/** 0부터 1까지, 넣은 값이 같으면 늘 같은 수 */
const dice = (...k: number[]) => { let h = 2166136261; for (const x of k) { h = Math.imul(h ^ x, 16777619); h ^= h >>> 13; h = Math.imul(h, 1540483477); h ^= h >>> 15; } return (h >>> 0) / 4294967296; };
const cut = (n: number) => Math.round(n * 100) / 100;

/** 차례가 된 지 ms만큼 지났을 때의 손. 아직 손을 대지 않았으면 null */
export function muse(m: Musing, round: number, turn: number, ms: number): CardSign | null {
  if (m.n < 1) return null; let at = 250 + dice(round, turn, m.seat) * 350; if (ms < at) return null;
  if (m.shake !== undefined) { const u = (ms - at) % 1900; return u > 700 ? null : { z: m.zone, i: m.shake, h: false, t: 0, x: cut(Math.sin(u / 45) * .16 * (1 - u / 700)), y: -.12 }; }
  for (let k = 0; k < 60; k++) {
    const r = (j: number) => dice(round, turn, m.seat, k, j), pull = k > 0 && r(1) < .4, long = pull ? 520 + r(2) * 480 : 260 + r(2) * 420;
    if (ms < at + long) {
      const u = (ms - at) / long, i = Math.floor(r(3) * m.n), wave = Math.sin(Math.PI * u);
      // 살짝 빼 보다가 도로 넣거나, 손만 대고 지나간다
      return pull ? { z: m.zone, i, h: true, t: cut(wave * (.12 + r(4) * .2)), x: cut(Math.sin(u * 14) * .1 * wave), y: 0 } : { z: m.zone, i, h: false, t: 0, x: 0, y: cut(-.08 * wave) };
    }
    at += long + (r(5) < .25 ? 200 : 0); if (ms < at) return null;
  }
  return null;
}
