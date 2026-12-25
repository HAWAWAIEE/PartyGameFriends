// 칩 그림. 금액을 칩으로 나누고, 쌓인 모양을 SVG로 그린다. 움직임은 effects.ts가 맡는다.
export const VALUES = [5000, 1000, 500, 100, 25, 5, 1] as const;
const COLOR: Record<number, [face: string, side: string, mark: string]> = {
  5000: ['#f08a3c', '#b45c18', '#fff4ea'], 1000: ['#4aa3d8', '#26709c', '#fff4ea'], 500: ['#8a5be0', '#6238b0', '#fff4ea'], 100: ['#343648', '#1d1e2a', '#fff4ea'], 25: ['#35a866', '#207345', '#fff4ea'],
  5: ['#e2474b', '#a9262c', '#fff4ea'], 1: ['#fbf4e6', '#cdbfa8', '#7d6f8f'],
};
// 큰 칩으로만 바꾸면 1,000이 두 개뿐이라, 작은 칩을 이만큼씩 남겨 더미처럼 보이게 한다
const KEEP = [4000, 900, 400, 75, 20, 0, 0];

/** 금액을 칩으로. 합은 언제나 금액과 같다 */
export function split(amount: number, rich = true): number[] {
  const out: number[] = []; let rest = amount;
  VALUES.forEach((d, i) => { const k = Math.max(0, Math.floor((rest - (rich ? KEEP[i] : 0)) / d)); for (let j = 0; j < k; j++) out.push(d); rest -= k * d; });
  return out;
}
/** 날아갈 칩. 적으면 잘게 부수고 많으면 묶어서, 금액이 커질수록 많아 보이되 끝없이 늘지는 않게 한다 */
export function handful(amount: number, min: number, max: number): { chip: number; worth: number }[] {
  let list = split(amount, false);
  while (list.length < min) {
    const i = list.findIndex(d => d > 1); if (i < 0) break;
    const d = list[i], small = VALUES[VALUES.indexOf(d as 500) + 1]; list.splice(i, 1, ...Array<number>(d / small).fill(small));
  }
  const out = list.slice(0, max).map(d => ({ chip: d, worth: d }));
  if (out.length) out[out.length - 1].worth += list.slice(max).reduce((a, b) => a + b, 0);
  return out;
}

const R = 8.5, RY = 3.7, T = 3.1;   // 칩의 반지름, 눕혀 본 세로 반지름, 두께
const f = (n: number) => +n.toFixed(1);
/** 옆에서 살짝 내려다본 칩 하나. y는 윗면의 가운데 */
function disc(x: number, y: number, d: number, k: number, top: boolean): string {
  const [face, side, mark] = COLOR[d], turn = [-5.4, -1.6, 2.4, 6][k % 4], marks = [turn - 7.2, turn, turn + 7.2].filter(a => Math.abs(a) < R - 1);
  const edge = marks.map(a => { const dy = RY * Math.sqrt(1 - (a / R) ** 2); return `M${f(x + a)} ${f(y + dy)}v${T}`; }).join('');
  return `<path fill="${side}" d="M${f(x - R)} ${f(y)}v${T}a${R} ${RY} 0 0 0 ${R * 2} 0v-${T}z"/><path stroke="${mark}" stroke-width="2.4" d="${edge}"/><ellipse cx="${f(x)}" cy="${f(y)}" rx="${R}" ry="${RY}" fill="${face}" stroke="#0005" stroke-width=".5"/>`
    + (top ? `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${R - 1.3}" ry="${RY - .7}" fill="none" stroke="${mark}" stroke-width="1.7" stroke-dasharray="3.4 3.6"/><ellipse cx="${f(x)}" cy="${f(y)}" rx="${R - 3.6}" ry="${RY - 1.7}" fill="${side}" stroke="${mark}" stroke-width=".5"/>` : '');
}
type Slots = readonly (readonly [x: number, y: number])[];
// 뒤에서 앞 순서로 겹쳐 그린다. 값은 바닥의 가운데
const BANK: Slots = [[17, 29], [35, 30], [9.5, 35], [26.5, 36], [43, 35.5]], POT: Slots = [[36, 29], [55, 28.5], [18, 32], [73, 32], [45, 34], [27, 38.5], [63, 38.5], [82, 38.5], [9.5, 38.5]];
function pile(amount: number, slots: Slots, high: number, w: number, h: number, messy: number): string {
  if (amount <= 0) return '';
  const stacks: number[][] = [];
  for (const d of split(amount)) { const s = stacks.at(-1); if (s && s[0] === d && s.length < high) s.push(d); else stacks.push([d]); }
  const kept = stacks.slice(0, slots.length);
  // 가운데 자리부터 채우고, 그릴 때는 뒤에서 앞으로
  const order = slots.map((_, i) => i).sort((a, b) => Math.abs(slots[a][0] - w / 2) - Math.abs(slots[b][0] - w / 2)).slice(0, kept.length).sort((a, b) => slots[a][1] - slots[b][1]);
  const body = order.map((slot, n) => kept[n].map((d, k) => disc(slots[slot][0] + messy * [0, 1, -.6, .8, -1][(k * 3 + n) % 5], slots[slot][1] - T - k * T, d, k + n, k === kept[n].length - 1)).join('')).join('');
  return `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true">${body}</svg>`;
}
/** 자리마다 가진 칩 */
export const bankOf = (amount: number) => pile(amount, BANK, 8, 53, 42, .3);
/** 가운데 모인 칩. 조금 흐트러져 있다 */
export const potOf = (amount: number) => pile(amount, POT, 5, 92, 44, 1.1);
export const oneChip = (d: number) => `<svg viewBox="0 0 18 12" aria-hidden="true">${disc(9, 4.2, d, 1, true)}</svg>`;
