// 칩이 없는 게임의 결과표
import { esc, LEVEL, num } from '../../../core/screen/index.ts';
import type { TallyRow } from './tally.ts';

export const tallyList = (rows: TallyRow[], line: (r: TallyRow) => string) => `<ol>${rows.map(r => `<li><b>${esc(r.name)}</b><span class="net">${line(r)}</span><span class="hint">${r.level ? `AI ${LEVEL[r.level]}, ` : ''}${num(r.rounds)}판</span></li>`).join('')}</ol>`;
