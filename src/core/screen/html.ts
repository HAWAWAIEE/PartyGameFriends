// 화면을 글자로 만들 때 함께 쓰는 것
import type { Level } from '../contracts/index.ts';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string) => s.replace(/[&<>"']/g, c => ESC[c]);
export const num = (n: number) => n.toLocaleString('ko-KR');
export const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + num(Math.abs(n));
export const LEVEL: Record<Level, string> = { low: '하수', mid: '중수', high: '고수' };
export const svgIcon = (body: string) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
/** 하나를 고르는 버튼 줄 */
export const pick = (what: string, on: string[], all: readonly (readonly [string, string])[], more = '') => `<div class="pick">${all.map(([k, t]) => `<button type="button" data-do="${what}" data-k="${k}"${more} aria-pressed="${on.includes(k)}">${t}</button>`).join('')}</div>`;
