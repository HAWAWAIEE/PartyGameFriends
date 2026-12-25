// 둘러앉은 자리. 위치는 table.css에 있다. 카드 게임의 테이블이 모두 같이 쓴다
import type { SeatInfo } from '../../../core/contracts/index.ts';
import { alone, clock, esc, type Shown } from '../../../core/screen/index.ts';
import { back } from './cards.ts';

// 상대가 몇 명인지에 따라, 내 자리에서 시계 방향으로
const SPOTS: Record<number, string[]> = {
  1: ['north'], 2: ['left high', 'right high'], 3: ['left high', 'north', 'right high'], 4: ['left low', 'left high', 'right high', 'right low'],
  5: ['left low', 'left high', 'north', 'right high', 'right low'], 6: ['left low', 'left mid', 'north west', 'north east', 'right mid', 'right low'],
  7: ['left low', 'left mid', 'north west', 'north', 'north east', 'right mid', 'right low'],
};
/** 나를 뺀 자리와 그 위치. 구경하는 중이면 모두 */
export function around({ room }: Shown<unknown>): { seat: number; spot: string }[] {
  const n = room.seats.length, base = room.me ?? 0, all = Array.from({ length: n }, (_, i) => (base + i) % n);
  return room.me === null ? all.map((seat, i) => ({ seat, spot: [...SPOTS[n - 1], 'south'][i] })) : all.slice(1).map((seat, i) => ({ seat, spot: SPOTS[n - 1][i] }));
}
/** 테이블 전체를 감싸는 칸 */
export const ring = ({ room }: Shown<unknown>, inside: string) => `<div class="${room.seats.length > 6 ? 'crowd' : ''} n${room.seats.length - 1}">${inside}</div>`;
export interface PodParts { cls?: string; above?: string; badge?: string; big: string; small?: string; hot?: boolean; after?: string }
/** 상대 한 명의 칸: 카드, 이름, 큰 글자, 작은 글자 */
export function pod(p: Shown<unknown>, s: SeatInfo, spot: string, o: PodParts): string {
  const turn = p.room.turn?.seats.includes(s.seat) ?? false, state = s.offline ? '연결 끊김' : s.away ? '자리 비움' : '';
  return `<section class="pod ${spot} ${turn ? 'turn' : ''} ${o.cls ?? ''}">${o.above ?? ''}<div class="box">${o.badge ?? ''}
    <div class="name"><span>${esc(s.name)}</span>${s.kind === 'ai' ? '<em>AI</em>' : ''}</div><div class="stack">${o.big}</div>
    <div class="did ${o.hot ? 'hot' : ''}">${state || o.small || ''}</div>${turn ? clock(p) : ''}</div>${o.after ?? ''}</section>`;
}
/** 판이 돌지 않을 때 가운데에 쓰는 말 */
export function idleWord(p: Shown<unknown>): string {
  const { host, solo } = p; return `<div class="say">${alone(p) ? `같이 할 사람이 없어요<small>${host ? '새 사람을 받으면 이어서 해요' : '방장이 새 사람을 받으면 이어져요'}</small>` : solo ? '곧 시작해요' : '사람을 기다리고 있어요'}</div>`;
}
/** 카드 엔진이 카드를 띄우는 층 */
export const fxLayer = '<div id="cardfx" aria-hidden="true"></div>';
/** 테이블의 뼈대. over에는 테이블 위에 더 얹을 구역을 넣는다 */
export const frame = (over = '') => `<div class="felt"><div id="felt"></div>${over}<div class="float"><div id="ask"></div></div></div><div class="me" id="me" data-spot="me"></div><div class="bar" id="bar"></div>${fxLayer}`;
/** 상대가 든 카드의 뒷면. 많으면 몇 장만 그린다. 장수는 글자로 보인다 */
export const backs = (seat: number, n: number, most = 6) => `<div class="cards" data-spot="seat:${seat}">${back.repeat(Math.min(n, most))}</div>`;
