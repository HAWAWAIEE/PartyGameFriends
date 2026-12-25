// 테이블 화면. 받은 PlayerView를 그리기만 하고 규칙은 계산하지 않는다.
import { clock, commonBar, esc, num, one, signed, wait, whoseTurn, type Shown } from '../../../../core/screen/index.ts';
import { around, back, card, cardButton, gap, idleWord, ring, seatSpot, type CardRules, type Move } from '../../common/screen.ts';
import { merge, type PlayerView, type PokerEvent, type PokerView, type SeatView } from '../contracts.ts';
import { HAND, lastMove } from './format.ts';

/** 화면에만 있는 상태 */
export interface TableUi { picked: Set<number>; raising: number | null; odds: boolean }
export interface TableProps { p: Shown<PokerView>; v: PlayerView; before: PlayerView | null; ui: TableUi }

function pod(s: SeatView, spot: string, { p, v, before }: TableProps): string {
  const { host } = p;
  const turn = v.turn?.seat === s.seat, did = lastMove(v.log, s.seat), out = s.status === 'folded' || s.status === 'waiting', over = v.phase === 'result';
  const cards = s.cards ? `<div data-spot="seat:${s.seat}" class="cards open ${s.cards.length > 2 ? 'five' : 'two'}">${s.cards.map((c, i) => card(c, s.madeOf.includes(i) ? 'made' : '')).join('')}</div>`
    : `<div class="cards" data-spot="seat:${s.seat}">${s.cardCount && s.status !== 'folded' ? back.repeat(s.cardCount) : ''}</div>`;
  // 탈락한 자리. 새 사람이 청하고 있으면 답이 먼저고, 아무도 없으면 방장이 부를 수 있다
  const callable = s.bust && s.kind === 'ai' && host !== null && !s.next && !host.asking.some(k => k.seat === s.seat);
  const text = s.next ? `${esc(s.next)} 참가` : s.bust ? '탈락' : s.won ? `+${num(s.won)}` : over && s.rank ? esc(s.rank) : s.offline ? '연결 끊김' : s.away ? '자리 비움' : turn ? '생각 중' : s.status === 'folded' ? '폴드' : did?.text ?? '';
  return `<section class="pod ${spot} ${turn ? 'turn' : ''} ${s.bust ? `bust ${before?.handNo === v.handNo && !before.seats[s.seat]?.bust ? 'dying' : ''}` : out && !s.won ? 'out' : ''} ${s.won ? 'won' : ''}">
    ${cards}<div class="box">${s.bust ? '<div class="rip">R.I.P.</div>' : ''}${v.button === s.seat ? '<div class="dealer" title="버튼">D</div>' : ''}
    <div class="name"><span>${esc(s.name)}</span>${s.kind === 'ai' ? '<em>AI</em>' : ''}</div>${callable ? `<button class="callin" data-do="call-seat" data-k="${s.seat}" aria-label="${esc(s.name)} 자리에 다른 사람 부르기">+ 부르기</button>` : s.bust ? '' : `<div class="stack" data-stack="${s.seat}">${num(s.stack)}</div>`}
    <div class="did ${did?.hot || s.won ? 'hot' : ''}">${text}</div>${turn ? clock(p) : ''}</div><div class="bank" data-bank="${s.seat}"></div></section>`;
}
/** 상대가 바꾼 장수는 패를 읽는 단서라, 둘째 베팅 내내 보이게 한다 */
const drawnNote = (v: PlayerView, s: SeatView) => v.street === 'postdraw' && s.drawn !== null && s.status !== 'folded' ? `<div class="did">${s.drawn ? `${s.drawn}장 바꿈` : '안 바꿈'}</div>` : '';

export function felt(q: TableProps): string {
  const { p, v } = q, seats = around(p);
  const winner = v.phase === 'result' ? v.seats.find(s => s?.won && s.cards) : null, made = winner?.boardMadeOf ?? v.me?.boardMadeOf ?? [];
  const board = v.game === 'holdem' ? `<div class="board">${Array.from({ length: 5 }, (_, i) => v.board[i] ? card(v.board[i], made.includes(i) ? 'made' : '', `data-spot="board:${i}"`) : gap).join('')}</div>` : '';
  return ring(p, seats.map(({ seat, spot }) => { const s = v.seats[seat]; return s ? pod(s, spot, q).replace('</section>', drawnNote(v, s) + '</section>') : ''; }).join('')
    + `<div class="middle">${v.phase === 'idle' ? '' : `<div class="pot ${v.phase === 'result' ? 'gone' : ''}"><div class="heap" id="heap"></div><span>팟 <b id="potnum">${num(v.pot)}</b></span></div>`}${v.phase === 'idle' ? '' : board}${say(q)}</div>${v.me ? `<div class="bank mybank" data-bank="${v.me.seat}"></div>` : ''}`);
}
function say({ p, v }: TableProps): string {
  if (v.phase === 'result') {
    const w = v.log.filter(e => e.type === 'potWon'), mine = w.find(e => e.seat === v.me?.seat);
    const line = w.map(e => `${e.seat === v.me?.seat ? '내' : esc(v.seats[e.seat]?.name ?? '')}${e.seat === v.me?.seat ? '가' : ' 님이'} ${num(e.amount)} 획득`).slice(0, 2).join('<br>');
    return `<div class="say result">${line}<small>${esc((mine ?? w[0])?.rank ?? '모두 폴드')}</small></div>`;
  }
  if (v.phase === 'idle') return p.m.out ? '<div class="say">칩을 다 잃었어요</div>' : idleWord(p);
  if (v.street === 'draw') return `<div class="say">카드 교환<small>${v.legal ? '버릴 카드를 최대 3장 고르세요' : ''}</small></div>`;
  return '';
}

export function mine({ p: { m }, v, ui }: TableProps): string {
  const me = v.me, s = me ? v.seats[me.seat]! : null;
  if (!me || !s) return `<div class="info"><span>${m.seated ? '' : '구경하고 있어요. 자리가 나면 다음 판부터 앉아요'}</span></div>`;
  const picking = v.legal?.discard != null, did = lastMove(v.log, me.seat);
  const cards = me.cards.map((c, i) => {
    const cls = me.madeOf.includes(i) ? 'made' : '', at = `data-spot="hand:${i}"`;
    return picking ? cardButton(c, `${at} data-do="pick" data-i="${i}" aria-pressed="${ui.picked.has(i)}"`, cls, ui.picked.has(i) ? ', 버릴 카드' : '') : card(c, cls, at);
  }).join('') || (v.game === 'holdem' ? gap.repeat(2) : gap.repeat(5));
  return `<div class="info">${v.button === me.seat ? '<div class="dealer mydealer" title="버튼">D</div>' : ''}<span>${esc(s.name)}</span><b data-stack="${me.seat}">${num(s.stack)}</b>
    ${s.status === 'folded' ? '<span class="did">폴드</span>' : did && !v.legal ? `<span class="did">${did.text}</span>` : ''}${me.rank ? `<span class="rank ${v.phase === 'result' ? 'late' : ''}">${esc(me.rank)}</span>` : `<span class="did">손익 ${signed(v.net)}</span>`}</div>
    <button class="round peek ${v.game}" data-do="odds" aria-expanded="${ui.odds}" aria-label="가까운 족보와 확률">${HAND}</button>
    <div class="hand ${me.cards.length === 5 || (!me.cards.length && v.game === 'draw') ? 'five' : ''}">${cards}</div>`;
}

export function bar({ p, v, ui }: TableProps): string {
  const s = v.me ? v.seats[v.me.seat]! : null;
  if (p.m.out) return one('rebuy', `${num(v.next.buyIn)}칩으로 다시 바이인`);
  const common = commonBar(p); if (common !== null) return common;
  const L = v.legal;
  if (!L) return wait(s?.status === 'folded' ? '이번 판은 접었어요' : s?.status === 'allIn' ? '올인했어요' : whoseTurn(p));
  const top = clock(p);
  if (L.discard !== null) return top + one('discard', ui.picked.size ? `${ui.picked.size}장 바꾸기` : '그대로 두기');
  const callText = L.check ? '체크' : `${L.call === s!.stack ? '올인 콜' : '콜'} ${num(L.call)}`, bet = v.seats.every(x => !x?.bet);
  let raise = '';
  if (L.raise && ui.raising !== null) {
    const { min, max } = L.raise, x = ui.raising, picks = raisePicks(v);
    raise = `<div class="raise"><div class="picks">${picks.map(p => `<button data-do="amount" data-n="${p.to}">${p.label}</button>`).join('')}</div>
      <div class="slide"><button data-do="amount" data-n="${Math.max(min, x - v.blinds.big)}" aria-label="${v.blinds.big} 내리기">−</button><input id="amount" type="range" min="${min}" max="${max}" step="1" value="${x}" aria-label="올릴 금액"><button data-do="amount" data-n="${Math.min(max, x + v.blinds.big)}" aria-label="${v.blinds.big} 올리기">+</button></div></div>`;
    return `${top}${raise}<div class="row"><button class="quiet" data-do="noraise">취소</button><button class="go" id="confirm" data-do="raise">${raiseLabel(x, max, bet)}</button></div>`;
  }
  return `${top}<div class="row"><button data-do="fold">폴드</button><button class="go" data-do="call">${callText}</button>${L.raise ? `<button data-do="${L.raise.min === L.raise.max ? 'allin' : 'openraise'}">${L.raise.min === L.raise.max ? `올인 ${num(L.raise.max)}` : bet ? '베팅' : '레이즈'}</button>` : ''}</div>`;
}
export const raiseLabel = (x: number, max: number, bet: boolean) => x >= max ? `올인 ${num(max)}` : bet ? `${num(x)} 베팅` : `${num(x)}으로 레이즈`;
/** 팟 베팅 = 콜한 뒤의 팟만큼 더 얹는 것 */
export function raisePicks(v: PlayerView): { label: string; to: number }[] {
  const L = v.legal!, { min, max } = L.raise!, mineBet = v.seats[v.me!.seat]!.bet, price = mineBet + L.call, after = v.pot + L.call;
  const to = (f: number) => Math.min(max, Math.max(min, Math.round(price + after * f)));
  return [{ label: '최소', to: min }, { label: '1/2 팟', to: to(.5) }, { label: '팟', to: to(1) }, { label: '올인', to: max }];
}

/** 올인 뒤 남은 카드가 한꺼번에 오면 플랍, 턴, 리버 순서로 연다. 칩도 이 간격에 맞춘다 */
export const STREET = 700;
/** 카드 엔진에 알려 주는 것. 포커는 끌어서 하는 것이 없고, 나눠 주기, 공용 카드, 바꾸기, 접기, 패 공개의 움직임만 맡긴다. 베팅은 그대로다 */
export const rules: CardRules<PokerView, PokerEvent> = {
  moves(p, events, fresh) {
    const v = merge(p.room, p.view), before = p.before && merge(p.before.room, p.before.view), me = p.room.me, out: Move[] = [], { dealt } = p.room;
    if (fresh) {
      const at = dealt.indexOf(v.button!), order = [...dealt.slice(at + 1), ...dealt.slice(0, at + 1)], n = v.game === 'holdem' ? 2 : 5;
      for (let i = 0; i < n; i++) order.forEach((seat, k) => { const delay = (i * order.length + k) * (n > 2 ? 24 : 50), c = v.me?.cards[i]; if (seat !== me) out.push({ from: 'middle', to: `seat:${seat}#${i}`, delay }); else if (c) out.push({ from: 'middle', to: `hand:${i}`, card: c, turn: 'up', delay }); });
    }
    const old = fresh ? 0 : before?.board.length ?? 0, step = (x: number) => Math.max(0, x - 2);
    v.board.slice(old).forEach((c, k) => { const i = old + k; out.push({ from: 'middle', to: `board:${i}`, card: c, turn: 'up', delay: (step(i) - step(old)) * STREET + (i < 3 ? k * 90 : 0) }); });
    for (const e of events) {
      if (e.type === 'acted' && e.move === 'fold' && e.seat !== me) for (let i = 0; i < 2; i++) out.push({ from: seatSpot(p, e.seat), to: 'middle', gone: true, delay: i * 50 });
      else if (e.type === 'drew' && e.count) {
        const had = before?.me?.cards ?? [];
        if (e.seat === me) v.me!.cards.forEach((c, i) => { if (had.includes(c)) return; out.push({ from: `hand:${i}`, to: 'middle', card: had[i], turn: 'down', gone: true }, { from: 'middle', to: `hand:${i}`, card: c, turn: 'up', delay: 260 + i * 60 }); });
        else for (let i = 0; i < e.count; i++) out.push({ from: `seat:${e.seat}#${i}`, to: 'middle', gone: true, delay: i * 40 }, { from: 'middle', to: `seat:${e.seat}#${i}`, delay: 260 + i * 60 });
      }
    }
    if (v.phase === 'result' && before?.phase === 'playing') for (const s of v.seats) if (s?.cards && s.seat !== me) s.cards.forEach((c, i) => out.push({ from: `seat:${s.seat}#${i}`, to: `seat:${s.seat}#${i}`, card: c, turn: 'up', delay: i * 60 }));
    return out;
  },
};
