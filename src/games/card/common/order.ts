import type { Seat } from '../../../core/contracts/index.ts';

/** from 다음에 오는, 아직 하고 있는 자리. 한 바퀴를 돌아 자기 자신이 될 수도 있다 */
export function after(alive: readonly Seat[], from: Seat, dir: 1 | -1 = 1): Seat {
  const list = [...alive].sort((a, b) => (a - b) * dir); return list.find(s => (s - from) * dir > 0) ?? list[0];
}
/** 판마다 먼저 하는 사람을 한 칸씩 돌린다. 첫 판은 아무나 */
export const leadFrom = (seats: readonly Seat[], last: Seat | null, random: () => number): Seat => last === null ? seats[Math.floor(random() * seats.length)] : after(seats, last);
