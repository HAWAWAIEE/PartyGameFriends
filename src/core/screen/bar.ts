// 아래 버튼 줄 가운데 어떤 게임이든 똑같은 부분
import { esc } from './html.ts';
import type { Shown } from './contract.ts';

export const wait = (text: string) => `<div class="wait">${text}</div>`;
export const one = (what: string, label: string) => `<div class="row"><button class="go" data-do="${what}">${label}</button></div>`;
/** 같이 할 사람이 모자라 판을 시작할 수 없다 */
export const alone = (p: Shown<unknown>, min = 2) => p.room.phase === 'idle' && p.room.seats.filter(s => s && !s.out).length < min;
/** 게임의 버튼을 보일 때가 아니면 그 대신 보일 것. null이면 게임이 그린다 */
export function commonBar(p: Shown<unknown>, words: { next?: string; soon?: string } = {}): string | null {
  const { room, m, host, solo } = p, me = room.me === null ? null : room.seats[room.me];
  if (me?.away) return one('sit', '돌아왔어요');
  if (alone(p) && host && !host.asking.length) return one('call-any', '다른 사람 부르기');
  if (room.phase === 'result') return m.ready ? wait('다른 사람을 기다리고 있어요') : m.seated ? one('next', words.next ?? '다음 판') : wait('다음 판을 기다리고 있어요');
  if (!m.seated) return '<div class="row"><button data-do="sit">자리에 앉기</button></div>';
  if (room.phase === 'idle') return wait(solo ? words.soon ?? '곧 시작해요' : '기다리고 있어요');
  return null;
}
/** 지금 기다리는 사람 */
export const whoseTurn = ({ room }: Shown<unknown>) => { const s = room.turn && room.seats[room.turn.seats[0]]; return s ? `${esc(s.name)} 차례예요` : ''; };
export function clock({ room: { turn }, clockOffset }: Shown<unknown>): string {
  if (!turn || turn.deadline === null) return ''; const left = Math.max(0, turn.deadline - clockOffset - Date.now()); return `<div class="clock" data-until="${Date.now() + left}" data-limit="${turn.limit}"></div>`;
}
