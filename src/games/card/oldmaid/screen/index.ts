// 도둑잡기 화면. 지금 뽑히는 사람의 패를 가운데에 펼쳐 모두가 함께 본다.
import { clock, commonBar, esc, num, wait, whoseTurn, type GameScreen, type Playing, type Shown, type Tools } from '../../../../core/screen/index.ts';
import { around, backs, card, cardButton, cardSound, cardTable, frame, idleWord, pod, ring, seatSpot, spread, tallyList, type CardRules, type Move } from '../../common/screen.ts';
import type { Card, OldMaidEvent, OldMaidView, Results, Settings } from '../contracts.ts';

type P = Shown<OldMaidView>;
const nameOf = (p: P, seat: number) => seat === p.room.me ? '나' : esc(p.room.seats[seat]?.name ?? '');
/** 나는 '내가', 다른 사람은 '이름 님이' */
const who = (p: P, seat: number) => seat === p.room.me ? '내가' : `${nameOf(p, seat)} 님이`;
const lastTook = (log: unknown[]) => (log as OldMaidEvent[]).findLast(e => e.type === 'took');
const drawing = (p: P) => p.room.phase === 'playing' && p.room.me !== null && p.room.turn!.seats.includes(p.room.me);
const drawn = (p: P) => p.room.phase === 'playing' && p.room.me !== null && p.view.from === p.room.me;

function felt(p: P): string {
  const { room, view: v } = p, over = room.phase === 'result';
  const pods = around(p).map(({ seat, spot }) => {
    const s = room.seats[seat], x = v.seats[seat]; if (!s || !x) return ''; const thief = v.thief === seat, dealt = room.dealt.includes(seat);
    return pod(p, s, spot, { cls: thief ? 'thief' : x.place && !over ? 'out' : '', above: backs(seat, x.count), big: thief ? '도둑' : x.place ? `${x.place}등` : dealt ? `${x.count}장` : '', small: v.from === seat ? '뽑히는 중' : room.turn?.seats.includes(seat) ? '뽑는 중' : '', hot: v.from === seat });
  }).join('');
  return ring(p, `${pods}<div class="middle">${room.phase === 'idle' ? idleWord(p) : over ? ended(p) : center(p)}</div>`);
}
function center(p: P): string {
  const { room, view: v } = p, from = v.from!, n = v.seats[from]!.count, mine = drawing(p), up = v.lifted;
  const cards = Array.from({ length: n }, (_, i) => { const at = `class="card back ${i === up ? 'up' : ''}" data-spot="fan:${i}"`; return mine ? `<button ${at} data-grip="fan:${i}" data-do="take" data-at="${i}" aria-label="${i + 1}번째 카드${i === up ? ', 올라와 있음' : ''}"></button>` : `<div ${at}></div>`; });
  const e = lastTook(room.log), last = e?.type === 'took' ? e.pair ? `<div class="pair">${e.pair.map((c, i) => card(c, '', `data-spot="pair:${i}"`)).join('')}</div>` : '' : '';
  return `${last}<div class="from ${mine ? 'mine' : ''}">${spread(cards, 7)}</div><div class="say">${from === room.me ? '내 패' : `${nameOf(p, from)} 님의 패`}</div>`;
}
function ended(p: P): string {
  const { room, view: v } = p, t = v.thief!, me = t === room.me; return `${card('X1')}<div class="say result">${me ? '내가 도둑이에요' : `도둑은 ${nameOf(p, t)} 님`}</div>`;
}
function mine(p: P): string {
  const { room, view: v } = p, me = room.me; if (me === null) return `<div class="info"><span>${p.m.seated ? '' : '구경하고 있어요. 자리가 나면 다음 판부터 앉아요'}</span></div>`;
  const s = v.seats[me]!, tease = drawn(p);
  const cards = v.hand.map((c, i) => { const cls = i === v.lifted && tease ? 'up' : '', at = `data-spot="hand:${i}"`; return tease ? cardButton(c, `${at} data-grip="hand:${i}" data-do="lift" data-at="${i}" aria-pressed="${i === v.lifted}"`, cls) : card(c, cls, at); });
  const news = v.thief === me ? '도둑' : s.place ? `${s.place}등` : '';
  return `<div class="info"><span>${esc(room.seats[me]!.name)}</span>${news ? `<b class="rank">${news}</b>` : room.dealt.includes(me) ? `<b>${v.hand.length}장</b>` : ''}${v.gave && !s.place && room.phase === 'playing' ? `<span class="did">뽑아 간 카드</span><span class="mini">${card(v.gave)}</span>` : ''}</div>${cards.length ? spread(cards) : ''}`;
}
function bar(p: P): string {
  const common = commonBar(p); if (common !== null) return common;
  if (drawing(p)) return clock(p) + wait('내 차례');
  if (drawn(p)) return `<div class="row mid"><button data-do="mix">패 섞기</button></div>`;
  return wait(p.view.seats[p.room.me!]?.place ? '다 버렸어요' : whoseTurn(p));
}
/** 카드 엔진에 알려 주는 것: 무엇을 어디로 끌고, 남의 손은 어디에 보이고, 일어난 일은 어떻게 움직이는지 */
const rules = ({ act, toast }: Tools, now: () => P): CardRules<OldMaidView, OldMaidEvent> => {
  const raise = (at: number, up: boolean) => { if ((now().view.lifted === at) !== up) act({ type: 'lift', at: up ? at : null }); }, at = (name: string) => +name.split(':')[1];
  return {
    grip: (p, name) => name.startsWith('fan') ? drawing(p) ? { to: 'me', z: 'fan', i: at(name) } : null : drawn(p) ? { to: null, z: 'hand', i: at(name) } : null,
    drop: name => act({ type: 'take', at: at(name) }), tap: name => { if (name.startsWith('hand')) raise(at(name), now().view.lifted !== at(name)); else toast('내 쪽으로 끌어 오면 뽑아요'); }, tease: (name, up) => raise(at(name), up),
    // 뽑는 사람의 손은 가운데 패에 보이고, 뽑히는 사람에게는 자기 손의 그 카드도 같이 움직인다
    seen: (p, seat, s) => s.z === 'fan' && p.room.turn?.seats.includes(seat) ? { at: `fan:${s.i}`, to: seatSpot(p, seat), also: drawn(p) ? `hand:${s.i}` : null } : s.z === 'hand' && p.view.from === seat ? { at: `fan:${s.i}`, to: null } : null,
    musing(p) {
      const { seats, turn } = p.room, v = p.view, from = v.from!, by = turn!.seats[0], n = v.seats[from]!.count, ai = (s: number) => seats[s]?.kind === 'ai';
      return [...ai(by) ? [{ seat: by, zone: 'fan' as const, n }] : [], ...ai(from) && v.lifted !== null ? [{ seat: from, zone: 'hand' as const, n, shake: v.lifted }] : []];
    },
    mixed: (_, events) => events.some(e => e.type === 'mixed') ? ['fan', 'hand'] : [],
    moves(p, events, fresh) {
      const { room, view: v } = p, out: Move[] = [], me = room.me;
      if (fresh) { room.dealt.forEach((seat, k) => { if (seat === me) v.hand.forEach((c, i) => out.push({ from: 'middle', to: `hand:${i}`, card: c, turn: 'up', delay: 60 + i * 35 })); else for (let i = 0; i < 4; i++) out.push({ from: 'middle', to: seatSpot(p, seat), gone: true, delay: i * 130 + k * 28 }); }); return out; }
      for (const e of events) if (e.type === 'took') {
        const spot = seatSpot(p, e.seat), from = `fan:${e.at}`, by = e.seat;
        if (e.pair) { out.push({ from, by, held: e.at, to: spot, gone: true, ...by === me && { card: e.pair[1], turn: 'up' as const } }); e.pair.forEach((c, i) => out.push({ from: spot, to: `pair:${i}`, card: c, delay: 340 + i * 70, ...by !== me && { turn: 'up' as const } })); }
        else if (by === me) out.push({ from, by, held: e.at, to: `hand:${v.hand.indexOf(v.got!)}`, card: v.got, turn: 'up' }); else out.push({ from, by, held: e.at, to: spot, gone: true });
      }
      return out;
    },
  };
};
function open(tools: Tools): Playing<OldMaidView> {
  const { act } = tools; let now: P | null = null;
  return cardTable<OldMaidView, OldMaidEvent>(tools, rules(tools, () => now!)).wrap({
    draw(p) { now = p; return { felt: felt(p), me: mine(p), bar: bar(p) }; },
    news(p) {
      const same = p.before?.room.round === p.room.round && p.before.room.game.id === p.room.game.id; if (!same || document.hidden) return 0;
      for (const e of (p.room.log as OldMaidEvent[]).slice(p.before!.room.log.length)) {
        if (e.type === 'took') cardSound(e.pair ? 'put' : 'take'); else if (e.type === 'mixed') cardSound('take');
        else if (e.type === 'safe' && e.seat === p.room.me) cardSound('good'); else if (e.type === 'caught') cardSound(e.seat === p.room.me ? 'bad' : 'call');
      }
      return 0;
    },
    on: {
      take: el => act({ type: 'take', at: +el.dataset.at! }), mix: () => act({ type: 'mix' }),
      lift: el => { const at = +el.dataset.at!; act({ type: 'lift', at: now!.view.lifted === at ? null : at }); },
    },
  });
}
const pairs: [Card, Card] = ['7s', '7d'];
const help = () => `<section class="stackv"><h3>도둑잡기 하는 법</h3><ol class="steps">${['카드를 모두 나눠 가져요. 조커는 한 장뿐이에요.', '숫자가 같은 카드는 두 장씩 버려요.', '차례가 되면 앞사람의 패에서 한 장을 내 쪽으로 끌어 와요. 도중에 놓으면 도로 돌아가요. 짝이 맞으면 둘 다 버려요.', '패를 다 버리면 빠져나가요. 끝까지 조커를 들고 있는 사람이 도둑이에요.'].map(t => `<li>${t}</li>`).join('')}</ol>
    <div class="mini">${pairs.map(c => card(c)).join('')}<span class="gapw"></span>${card('X1')}</div></section>
  <section class="stackv"><h3>뽑힐 때</h3><p>상대가 만지는 카드가 내 손에서도 움직여요. 카드를 위로 끌어 올려 두거나 흔들면 모두에게 보여요. 조커를 올려도 되고, 아닌 것을 올려도 돼요. 패를 섞을 수도 있어요.</p></section>`;

export const oldmaidScreen: GameScreen<Settings, OldMaidView> = {
  id: 'oldmaid', v: 2, name: '도둑잡기', title: () => '도둑잡기', fields: [], frame: frame(), open, help,
  record: v => `${num(v.record.rounds)}판 중 도둑 <b>${num(v.record.losses)}번</b>`, myTurn: () => '내 차례예요. 한 장 끌어 오세요.',
  results: ({ rows }: Results) => tallyList(rows, r => `도둑 ${num(r.losses)}번`),
};
