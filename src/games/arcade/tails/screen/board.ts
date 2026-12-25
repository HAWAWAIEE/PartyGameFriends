// 판을 캔버스에 그린다. 받은 장면과 시각만 보고 그리고, 아무것도 정하지 않는다.
import { DX, DY } from '../way.ts';
import { FLIP, FOOD, ICE, INK, type Dir, type Frame, type Snake } from '../contracts.ts';
import { policy } from '../policy.ts';

export const COLORS = ['#ff7070', '#ffd24a', '#5fd38d', '#4fb8ff', '#c994ff', '#ff9f4d', '#ff97cd', '#8fe3dc'];
export const TRICK: Record<number, string> = { [INK]: '먹물', [ICE]: '얼음', [FLIP]: '거꾸로' };
export interface Boom { cells: number[]; seat: number; at: number }
export interface Paint { frame: Frame; tick: number; me: number | null; aim: Dir | null; bite: boolean; names: string[]; booms: Boom[]; still: boolean }
type Point = [x: number, y: number];
export const cellsOf = (f: Frame, s: Snake) => { const cells = [s.head]; for (const d of s.path) cells.push(cells.at(-1)! + DX[+d] + DY[+d] * f.w); return s.alive ? cells : []; };

export function paint(c: CanvasRenderingContext2D, width: number, p: Paint) {
  const { frame: f, tick } = p, u = width / f.w, cell = u, height = u * f.h, center = (cell: number): Point => [(cell % f.w + .5) * u, (Math.floor(cell / f.w) + .5) * u], mix = (a: Point, b: Point, k: number): Point => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const dot = ([x, y]: Point, r: number, color: string) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
  const line = (points: Point[], w: number, color: string) => { c.strokeStyle = color; c.lineWidth = w; c.beginPath(); points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke(); };
  c.lineCap = c.lineJoin = 'round'; c.fillStyle = '#23101a'; c.fillRect(0, 0, width, height); c.fillStyle = '#2b1621'; for (let y = 0; y < f.h; y++) for (let x = y % 2; x < f.w; x += 2) c.fillRect(x * u, y * u, u, u);

  for (const [cell, kind] of f.things) thing(center(cell), kind);
  for (const b of p.booms) { const k = (tick - b.at) / 14; if (k < 0 || k > 1) continue; c.globalAlpha = 1 - k; for (const cell of b.cells) dot(center(cell), u * (.35 + k * .5), COLORS[b.seat]); c.globalAlpha = 1; }
  if (f.soon !== null) { if (f.soon - tick < policy.shut.warn) { c.globalAlpha = p.still ? .45 : .25 + .3 * Math.abs(Math.sin(tick / 6)); wall(f.shut + 1, '#ff5a4d'); c.globalAlpha = 1; } wall(f.shut, '#7a2f45'); }
  const alive = f.snakes.filter(s => s.alive); for (const s of alive) snake(s); for (const s of alive) label(s);
  const mine = f.snakes.find(s => s.seat === p.me); if (mine?.alive && tick < mine.ink) splash(mine.ink);

  /** 바깥에서 n줄 */
  function wall(n: number, color: string) { const a = n * u; if (!n) return; c.fillStyle = color; c.beginPath(); c.rect(0, 0, width, height); if (width > a * 2 && height > a * 2) c.rect(a, a, width - a * 2, height - a * 2); c.fill('evenodd'); }
  function thing(at: Point, kind: number, u = cell) {
    const [x, y] = at, beat = p.still ? 1 : 1 + .08 * Math.sin(tick / 5); if (kind === FOOD) return dot(at, u * .2, '#ffe9a8');
    dot(at, u * .52 * beat, kind === INK ? '#0b0710' : kind === ICE ? '#d6f3ff' : '#8a4bff'); c.strokeStyle = kind === ICE ? '#4fb8ff' : '#fff'; c.lineWidth = u * .09; c.beginPath(); c.arc(x, y, u * .52 * beat, 0, 7); c.stroke();
    if (kind === INK) { dot([x - u * .12, y - u * .06], u * .13, '#fff'); dot([x + u * .16, y + u * .1], u * .08, '#fff'); }
    else if (kind === ICE) for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3, dx = Math.cos(a) * u * .32, dy = Math.sin(a) * u * .32; line([[x - dx, y - dy], [x + dx, y + dy]], u * .09, '#1d7fc4'); }
    else for (const k of [-1, 1]) { const yy = y + k * u * .15, tip = x + k * u * .3; line([[x - k * u * .28, yy], [tip, yy]], u * .09, '#fff'); line([[tip - k * u * .14, yy - u * .12], [tip, yy], [tip - k * u * .14, yy + u * .12]], u * .09, '#fff'); }
  }
  function snake(s: Snake) {
    const cells = cellsOf(f, s).map(center), k = Math.max(0, Math.min(1, (tick - s.at) / s.per)), me = s.seat === p.me, color = COLORS[s.seat]; if (cells.length < 2) return;
    const head = mix(cells[1], cells[0], k), end = s.was === null ? null : mix(center(s.was), cells.at(-1)!, k), all = [head, ...cells.slice(1), ...(end ? [end] : [])], from = p.bite ? Math.max(policy.tailLeft, cells.length - policy.tail) : cells.length;
    if (me) line(all, u * .98, '#fff'); if (tick < s.ice) line(all, u * 1.02, '#9fe0ff');
    line(all, u * .78, color); if (from < cells.length) { const tail = [...cells.slice(from), ...(end ? [end] : [])]; if (tail.length < 2) tail.push(tail[0]); line(tail, u * .78, '#fff'); line(tail, u * .5, color); } // 물 수 있는 꼬리는 속이 비어 보인다
    const d = me && p.aim !== null ? p.aim : s.dir, fx = DX[d], fy = DY[d]; dot(head, u * .47, color); for (const side of [-1, 1]) { const e: Point = [head[0] + (fx * .16 - fy * side * .2) * u, head[1] + (fy * .16 + fx * side * .2) * u]; dot(e, u * .15, '#fff'); dot([e[0] + fx * u * .06, e[1] + fy * u * .06], u * .08, '#1b1b24'); }
  }
  function label(s: Snake) {
    const cells = cellsOf(f, s).map(center), k = Math.max(0, Math.min(1, (tick - s.at) / s.per)), [x, y] = mix(cells[1] ?? cells[0], cells[0], k), on = [INK, ICE, FLIP].filter(t => tick < (t === INK ? s.ink : t === ICE ? s.ice : s.flip)).map(t => TRICK[t]);
    const text = [p.names[s.seat], ...on].filter(Boolean).join(' '); if (!text) return; c.font = `700 ${Math.max(11, u * .62)}px 'IBM Plex Sans KR', 'Apple SD Gothic Neo', sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    const half = c.measureText(text).width / 2 + (s.held ? u * .9 : 2), tx = Math.min(width - half, Math.max(half, x)), ty = y < u * 1.5 ? y + u * 1.05 : y - u * .95; c.lineWidth = 3; c.strokeStyle = '#1b0b13'; c.strokeText(text, tx, ty); c.fillStyle = on.length ? '#ffdf6b' : '#fff4ea'; c.fillText(text, tx, ty); if (s.held) thing([tx + half - u * .3, ty], s.held, u * .8); // 무엇을 갖고 있는지는 모두 본다
  }
  /** 내 화면에만 튀는 먹물 */
  function splash(until: number) {
    let seed = until; const r = () => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff; r(); c.globalAlpha = Math.min(1, (until - tick) / 18) * .95;
    for (let i = 0; i < 11; i++) { const x = r() * width, y = (i + r()) / 11 * height, big = width * (.1 + r() * .09); dot([x, y], big, '#07040a'); for (let j = 0; j < 4; j++) { const a = r() * 7, far = big * (1.1 + r() * .4); dot([x + Math.cos(a) * far, y + Math.sin(a) * far], big * (.12 + r() * .16), '#07040a'); } }
    c.globalAlpha = 1;
  }
}
