// 화면의 어디인지. 게임은 data-spot으로 이름만 붙이고, 좌표는 여기서만 잰다.
// 'fan:3'은 그 이름의 카드, 'seat:2#1'은 그 칸 안의 두 번째 카드, 'middle'은 테이블 가운데
export interface Box { x: number; y: number; w: number }      // 카드의 가운데와 너비
export interface Shift { x: number; y: number }

export function find(spot: string): HTMLElement | null {
  const [name, i] = spot.split('#'), el = name === 'middle' ? document.querySelector<HTMLElement>('.felt .middle') : document.querySelector<HTMLElement>(`[data-spot="${name}"]`);
  return i === undefined || !el ? el : el.querySelectorAll<HTMLElement>('.card')[+i] ?? null;
}
/** 카드가 아닌 칸이면 그 가운데에 놓인 카드로 친다. 화면에 없으면 null */
export function boxOf(el: HTMLElement | null): Box | null {
  const r = el?.getBoundingClientRect(); if (!r || !r.width) return null;
  const w = el!.classList.contains('card') ? r.width : el!.querySelector('.card')?.getBoundingClientRect().width || 44; return { x: r.left + r.width / 2, y: r.top + r.height / 2, w };
}
/** 손이 닿아 떠 있는 만큼은 뺀, 원래 자리 */
export function homeOf(el: HTMLElement | null): Box | null { const b = boxOf(el); if (!b) return null; const [x = 0, y = 0] = el!.style.translate.split(' ').map(n => parseFloat(n) || 0); return { ...b, x: b.x - x, y: b.y - y }; }
/** 지금 화면의 모든 자리. 새로 그리기 바로 전에 재 두면, 사라진 카드가 어디에서 떠났는지 알 수 있다 */
export function survey(): Map<string, Box> {
  const all = new Map<string, Box>(), put = (k: string, el: HTMLElement) => { const b = boxOf(el); if (b) all.set(k, b); };
  for (const el of document.querySelectorAll<HTMLElement>('.game [data-spot]')) { put(el.dataset.spot!, el); if (!el.classList.contains('card')) el.querySelectorAll<HTMLElement>('.card').forEach((c, i) => put(`${el.dataset.spot}#${i}`, c)); }
  const middle = find('middle'); if (middle) put('middle', middle); return all;
}
/** 손가락이나 카드가 이 자리에 들어왔는지 */
export function inside(el: HTMLElement | null, x: number, y: number, pad: number): boolean {
  const r = el?.getBoundingClientRect(); return !!r && !!r.width && x > r.left - pad && x < r.right + pad && y > r.top - pad && y < r.bottom + pad;
}
