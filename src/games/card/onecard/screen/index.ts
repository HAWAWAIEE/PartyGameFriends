// 원카드 화면
import { clock, commonBar, esc, num, svgIcon, wait, whoseTurn, type Field, type GameScreen, type Playing, type Shown, type Tools } from '../../../../core/screen/index.ts';
import { around, back, backs, card, cardButton, cardLabel, cardSound, cardTable, frame, idleWord, pod, ring, seatSpot, spread, SUIT, tallyList, type CardRules, type Move } from '../../common/screen.ts';
import type { Card, OneCardEvent, OneCardView, Results, Settings, Suit } from '../contracts.ts';
import { attackOf } from '../round.ts';

type P = Shown<OneCardView>;
const yes = (key: 'joker' | 'shout' | 'many' | 'shield', label: string, on: string, off: string): Field<Settings> => ({ key, label, choices: () => [['on', on], ['off', off]], get: s => s[key] ? 'on' : 'off', set: (s, k) => ({ ...s, [key]: k === 'on' }) });
const fields: Field<Settings>[] = [
  { key: 'hand', label: '처음 장수', choices: () => [['5', '5장'], ['7', '7장']], get: s => String(s.hand), set: (s, k) => ({ ...s, hand: k === '7' ? 7 : 5 }) },
  yes('joker', '조커', '넣기', '빼기'), yes('shout', '원카드 외치기', '하기', '안 하기'), yes('many', '같은 숫자 이어 내기', '되기', '안 되기'), yes('shield', '3으로 막기', '되기', '안 되기'),
  { key: 'bust', label: '탈락', choices: () => [['0', '없음'], ['15', '15장 넘으면'], ['20', '20장 넘으면']], get: s => String(s.bust), set: (s, k) => ({ ...s, bust: k === '15' ? 15 : k === '20' ? 20 : 0 }) },
  { key: 'finish', label: '끝내기', choices: () => [['first', '한 명이 다 내면'], ['last', '꼴찌가 나올 때까지']], get: s => s.finish, set: (s, k) => ({ ...s, finish: k === 'last' ? 'last' : 'first' }) },
];
const TURN = (dir: 1 | -1) => svgIcon(dir > 0 ? '<path d="M20 12a8 8 0 1 1-2.6-5.9M20 3v4.5h-4.5"/>' : '<path d="M4 12a8 8 0 1 0 2.6-5.9M4 3v4.5h4.5"/>');
const SUITS: Suit[] = ['s', 'h', 'd', 'c'];
const mark = (s: Suit) => `<span class="mark ${s}">${SUIT[s][0]}\uFE0E</span>`;
const myTurn = (p: P) => p.room.phase === 'playing' && p.room.me !== null && p.room.turn!.seats.includes(p.room.me);
const living = (p: P) => { const x = p.room.me === null ? null : p.view.seats[p.room.me]; return !!x && p.room.phase === 'playing' && p.room.dealt.includes(p.room.me!) && !x.bust && x.place === null; };

/** 이 자리가 마지막으로 한 일. 자기 차례가 한 바퀴 돌 때까지만 남는다 */
function lastMove(p: P, seat: number): { text: string; hot: boolean } | null {
  const log = p.room.log as OneCardEvent[];
  for (let i = log.length - 1; i >= Math.max(0, log.length - 2 * p.room.dealt.length); i--) {
    const e = log[i]; if (e.type === 'opened' || e.seat !== seat) continue;
    if (e.type === 'drew') return { text: `${e.count}장 먹음`, hot: e.attack }; if (e.type === 'shouted') return { text: '원카드!', hot: true }; if (e.type === 'caught') return { text: '못 외쳐서 1장', hot: true };
    return null;
  }
  return null;
}
const MOST = 6;                                               // 상대의 손은 이만큼까지만 그린다
/** 더미 맨 위 바로 아래 카드. 위의 것이 날아오는 동안 보인다 */
const under = (p: P) => { const laid = (p.room.log as OneCardEvent[]).filter(e => e.type === 'played' || e.type === 'opened'); return laid.at(-2)?.card ?? null; };
function felt(p: P): string {
  const { room, view: v } = p, over = room.phase === 'result';
  const pods = around(p).map(({ seat, spot }) => {
    const s = room.seats[seat], x = v.seats[seat]; if (!s || !x) return ''; const did = room.phase === 'idle' ? null : lastMove(p, seat), place = over ? v.ranking!.indexOf(seat) + 1 : x.place, dealt = room.dealt.includes(seat);
    return pod(p, s, spot, { cls: place === 1 ? 'first' : x.bust || (x.place && !over) ? 'out' : '', above: backs(seat, x.count, MOST), big: place ? `${place}등` : x.bust ? '탈락' : dealt ? `${x.count}장` : '', small: over ? x.bust ? '탈락' : x.count ? `${x.count}장 남음` : '' : did?.text, hot: did?.hot });
  }).join('');
  return ring(p, `${pods}<div class="middle">${room.phase === 'idle' ? idleWord(p) : center(p)}</div>`);
}
function center(p: P): string {
  const { room, view: v } = p, below = under(p), over = room.phase === 'result', mine = myTurn(p), last = room.log.findLast(e => (e as OneCardEvent).type === 'played') as Extract<OneCardEvent, { type: 'played' }> | undefined;
  const deck = `<div class="deck">${mine && !v.more ? `<button class="card back" data-spot="deck" data-grip="deck" data-do="draw" aria-label="${v.debt || 1}장 먹기"></button>` : back.replace('>', ' data-spot="deck">')}<small>${num(v.deck)}</small></div>`;
  const w = v.ranking?.[0], stuck = over && v.seats.every(s => !s || s.count > 0 || s.bust);
  const say = over ? `<div class="say result">${w === room.me ? '내가 1등이에요' : `${esc(room.seats[w!]?.name ?? '')} 님이 1등`}${stuck ? '<small>더는 낼 카드가 없어서, 적게 남은 순서예요</small>' : ''}</div>`
    : v.debt ? `<div class="say debt">+${v.debt}장</div>` : last?.suit && v.suit && last.card === v.top ? `<div class="say">${mark(v.suit)} ${SUIT[v.suit][1]}</div>` : '';
  return `<div class="piles"><div class="way" role="img" aria-label="${v.dir > 0 ? '시계 방향' : '시계 반대 방향'}">${room.dealt.length > 2 ? TURN(v.dir) : ''}</div>${deck}<div class="pile">${below ? `<div class="below" aria-hidden="true">${card(below)}</div>` : ''}${card(v.top!, '', 'data-spot="pile"')}</div><div class="way"></div></div>${say}`;
}
function hand(p: P, picked: Card | null): string {
  const { room, view: v } = p, me = room.me; if (me === null) return `<div class="info"><span>${p.m.seated ? '' : '구경하고 있어요. 자리가 나면 다음 판부터 앉아요'}</span></div>`;
  const s = v.seats[me]!, mine = myTurn(p), place = room.phase === 'result' ? v.ranking!.indexOf(me) + 1 : s.place, did = room.phase === 'idle' ? null : lastMove(p, me);
  const cards = v.hand.map(c => { const can = v.playable.includes(c), cls = `${c === picked ? 'picked' : ''} ${mine && !can ? 'dim' : ''}`, at = `data-spot="hand:${c}"${mine ? ` data-grip="hand:${c}"` : ''}`; return mine && can ? cardButton(c, `${at} data-do="play" data-c="${c}"`, cls, ', 내기') : card(c, cls, at); });
  return `<div class="info"><span>${esc(room.seats[me]!.name)}</span>${s.bust ? '<b>탈락</b>' : place ? `<b class="rank">${place}등</b>` : room.dealt.includes(me) ? `<b>${v.hand.length}장</b>` : ''}${did && !mine ? `<span class="did">${did.text}</span>` : ''}</div>${cards.length ? spread(cards) : ''}`;
}
function bar(p: P, picked: Card | null): string {
  const common = commonBar(p); if (common !== null) return common; const v = p.view;
  if (!myTurn(p)) return wait(p.room.me !== null && !living(p) ? (v.seats[p.room.me]?.bust ? '탈락했어요' : '다 냈어요') : whoseTurn(p));
  if (picked) return `${clock(p)}<div class="row suits">${SUITS.map(s => `<button data-do="suit" data-k="${s}" aria-label="${SUIT[s][1]}로 바꾸기">${mark(s)}</button>`).join('')}<button class="quiet" data-do="unpick">취소</button></div>`;
  if (v.more) return `${clock(p)}<div class="row mid"><button data-do="stop">그만 내기</button></div>`;
  return clock(p) + wait('내 차례');
}
/** 외칠 사람이 있는 동안만 크게 뜬다 */
const shout = (p: P) => living(p) && p.view.alone !== null ? '<button class="shout" data-do="shout">원카드!</button>' : '';

/** 손에 든 순서는 무늬와 숫자 순서라, 몇 번째를 만지는지 그대로 알리면 무엇인지 짐작할 수 있다. 카드마다 아무 번호나 붙여서 보낸다 */
const masks = () => { const of = new Map<Card, number>(); return (c: Card) => { if (!of.has(c)) of.set(c, crypto.getRandomValues(new Uint8Array(1))[0] % 54); return of.get(c)!; }; };
function open(tools: Tools): Playing<OneCardView> {
  const { act, redraw } = tools; let now: P | null = null, picked: Card | null = null, mask = masks(), round = 0; const cardOf = (name: string) => name.split(':')[1] as Card;
  /** 7은 무늬를 고를 때까지 더미 위에서 기다린다 */
  const lay = (c: Card) => { if (c[0] !== '7') return void act({ type: 'play', card: c }); picked = c; redraw(); return 'hold' as const; };
  const spotOf = (p: P, seat: number, i: number) => `seat:${seat}#${i % Math.max(1, Math.min(MOST, p.view.seats[seat]?.count ?? 1))}`;
  const table = cardTable<OneCardView, OneCardEvent>(tools, {
    // 낼 수 없는 카드도 만지고 흔들 수는 있다. 더미까지는 가지 않는다
    grip: (p, name) => !myTurn(p) || (picked && name !== `hand:${picked}`) ? null : name === 'deck' ? p.view.more ? null : { to: 'me', z: 'deck', i: 0 } : { to: p.view.playable.includes(cardOf(name)) ? 'pile' : null, z: 'hand', i: mask(cardOf(name)) },
    // 어떻게 하는지는 헤맬 때만 알려 준다
    tap: name => { if (name === 'deck') tools.toast('내 쪽으로 끌어 오면 먹어요'); else if (now?.view.playable.includes(cardOf(name))) tools.toast('가운데로 끌어서 내요'); },
    drop: name => name === 'deck' ? act({ type: 'draw' }) : lay(cardOf(name)),
    seen: (p, seat, s) => !p.room.turn?.seats.includes(seat) ? null : s.z === 'deck' ? { at: 'deck', to: seatSpot(p, seat) } : s.z === 'hand' ? { at: spotOf(p, seat, s.i), to: 'pile' } : null,
    musing: p => p.room.turn!.seats.flatMap(seat => p.room.seats[seat]?.kind === 'ai' ? [{ seat, zone: 'hand' as const, n: Math.min(MOST, p.view.seats[seat]!.count) }] : []),
    moves(p, events, fresh) {
      const { room, view: v } = p, me = room.me, out: Move[] = [];
      if (fresh) room.dealt.forEach((seat, k) => { const n = v.seats[seat]!.count; for (let i = 0; i < n; i++) { const delay = i * 90 + k * 30; out.push(seat !== me ? { from: 'deck', to: `seat:${seat}#${i}`, delay } : { from: 'deck', to: `hand:${v.hand[i]}`, card: v.hand[i], turn: 'up', delay }); } });
      else for (const e of events) {
        if (e.type === 'played') out.push({ from: e.seat === me ? `hand:${e.card}` : seatSpot(p, e.seat), to: 'pile', card: e.card, by: e.seat, ...e.seat !== me && { turn: 'up' as const } });
        else if (e.type === 'drew' || e.type === 'caught') {
          const n = e.type === 'drew' ? e.count : 1, first = e.type === 'drew' ? { by: e.seat } : {};
          if (e.seat === me) v.got.forEach((c, i) => out.push({ from: 'deck', to: `hand:${c}`, card: c, turn: 'up', delay: i * 90, ...!i && first })); else for (let i = 0; i < Math.min(5, n); i++) out.push({ from: 'deck', to: seatSpot(p, e.seat), gone: true, delay: i * 90, ...!i && first });
        }
      }
      return out;
    },
  });
  return table.wrap({
    draw(p) { now = p; if (round !== p.room.round) { round = p.room.round; mask = masks(); } if (picked && !p.view.playable.includes(picked)) picked = null; return { felt: felt(p), shout: shout(p), me: hand(p, picked), bar: bar(p, picked) }; },
    turned() { picked = null; },
    news(p) {
      const { room, before } = p; if (before?.room.round !== room.round || before.room.game.id !== room.game.id || document.hidden) return 0;
      const sounds = (room.log as OneCardEvent[]).slice(before.room.log.length).flatMap(e => e.type === 'played' ? [attackOf(e.card) ? 'hit' as const : 'put' as const] : e.type === 'drew' ? ['take' as const] : e.type === 'shouted' || e.type === 'caught' ? ['call' as const] : []);
      sounds.slice(-3).forEach((s, i) => setTimeout(() => cardSound(s), i * 160));
      if (room.phase === 'result' && before.room.phase === 'playing' && room.me !== null && room.dealt.includes(room.me)) { const at = p.view.ranking!.indexOf(room.me), end = at === 0 ? 'good' : at === p.view.ranking!.length - 1 ? 'bad' : null; if (end) setTimeout(() => cardSound(end), 350); }
      return 0;
    },
    on: {
      play: el => { lay(el.dataset.c!); }, unpick: () => { picked = null; table.back(); redraw(); }, draw: () => act({ type: 'draw' }), stop: () => act({ type: 'stop' }),
      suit: el => { if (!picked) return; act({ type: 'play', card: picked, suit: el.dataset.k as Suit }); table.sent(); }, shout: () => { if (now) act({ type: 'shout' }); },
    },
  });
}
const does: [Card[], string][] = [[['2s'], '다음 사람이 2장 먹어요'], [['Ah'], '3장. 스페이드 A는 5장'], [['X1'], '5장'], [['X2'], '7장'], [['Jd'], '다음 사람을 건너뛰어요. 이어서 내면 그만큼 더'], [['Qc'], '도는 방향이 바뀌어요. 둘이 할 때는 한 번 더 내요'], [['Kh'], '한 번 더 내요'], [['7s'], '무늬를 바꿔요']];
const help = ({ room }: P) => { const s = room.settings as Settings, last = s.finish === 'last'; return `<section class="stackv"><h3>원카드 하는 법</h3><ol class="steps">${[
    '가운데 카드와 무늬나 숫자가 같은 카드를 한 장 가운데로 끌어서 내요. 도중에 놓으면 도로 돌아와요.', ...s.many ? ['같은 숫자가 더 있으면 차례가 안 넘어가요. 이어서 내거나 "그만 내기"를 눌러요.'] : [], '낼 카드가 없으면 더미에서 한 장 끌어 와서 먹어요. 있어도 먹을 수 있고, 먹으면 차례가 끝나요.', ...s.shout ? ['누가 한 장 남으면 "원카드!"를 눌러요. 남이 먼저 누르면 한 장 먹어요.'] : [], ...s.bust ? [`손에 ${s.bust}장이 넘으면 탈락이에요.`] : [], last ? '꼴찌가 나올 때까지 이어서 해요.' : '한 명이 다 내면 끝나고, 나머지는 적게 남은 순서예요.'].map(t => `<li>${t}</li>`).join('')}</ol></section>
  <section class="stackv"><h3>특별한 카드</h3><ul class="does">${does.filter(([c]) => s.joker || c[0][0] !== 'X').map(([c, t]) => `<li>${c.map(x => card(x)).join('')}<span><b>${cardLabel(c[0]).replace(/^\S+ (?=\w)/, '')}</b> ${t}</span></li>`).join('')}</ul></section>
  <section class="stackv"><h3>공격 막기</h3><p>2는 2나 같은 무늬 A로, A는 A로 넘겨요.${s.joker ? ' 조커는 무엇이든 받아 넘기고, 조커는 조커로만 막아요.' : ''}${s.shield ? ' 같은 무늬 3을 내면 공격이 사라져요.' : ''} 넘기면 장수가 쌓여요.${s.many ? ' 이어서 낸 공격 카드도 모두 더해져요.' : ''}</p></section>`; };

export const onecardScreen: GameScreen<Settings, OneCardView> = {
  id: 'onecard', v: 2, name: '원카드', title: () => '원카드', fields, frame: frame('<div id="shout"></div>'), open, help,
  record: v => `${num(v.record.rounds)}판 중 1등 <b>${num(v.record.wins)}번</b>`, myTurn: v => v.debt ? `내 차례예요. ${v.debt}장 공격이 왔어요.` : '내 차례예요.',
  results: ({ rows }: Results) => tallyList(rows, r => `1등 ${num(r.wins)}번`),
};
