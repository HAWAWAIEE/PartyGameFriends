// 포커 화면을 규격에 끼우는 곳
import { esc, LEVEL, num, signed, type Field, type GameScreen, type Playing, type Shown, type Tools } from '../../../../core/screen/index.ts';
import { merge, type PokerEvent, type PokerView, type Results, type Settings } from '../contracts.ts';
import { policy } from '../policy.ts';
import { cardTable, fxLayer } from '../../common/screen.ts';
import { paint, play, stop } from './effects.ts';
import { SHORT, GAME, traits } from './format.ts';
import { help, odds } from './help.ts';
import { bar, felt, mine, raiseLabel, rules, type TableProps, type TableUi } from './table.ts';

const { blindChoices, buyInChoices } = policy.table;
const fields: Field<Settings>[] = [
  { key: 'variant', label: '종목', first: true, ask: '어떤 포커를 칠까요?', choices: () => [['holdem', GAME.holdem], ['draw', GAME.draw]], get: s => s.variant, set: (s, k) => ({ ...s, variant: k as Settings['variant'] }) },
  { key: 'blinds', label: '블라인드', ask: '블라인드는 얼마로 할까요?', choices: () => blindChoices.map(b => [`${b.small}/${b.big}`, `${b.small}/${b.big}`]), get: s => `${s.small}/${s.big}`, set: (s, k) => { const [small, big] = k.split('/').map(Number); return { ...s, small, big }; } },
  { key: 'buyin', label: '시작 칩', ask: '시작 칩은 얼마로 할까요?', choices: s => buyInChoices.map(n => [String(n), num(n), `${num(n / s.big)}BB`]), get: s => String(s.buyIn), set: (s, k) => ({ ...s, buyIn: +k }), note: '새로 앉거나 다시 바이인할 때부터 바뀌어요.' },
];

function open(tools: Tools): Playing<PokerView> {
  const ui: TableUi = { picked: new Set(), raising: null, odds: false }; let now: TableProps | null = null;
  const props = (p: Shown<PokerView>): TableProps => ({ p, v: merge(p.room, p.view), before: p.before && merge(p.before.room, p.before.view), ui }), legal = () => now!.v.legal!, { act, redraw } = tools;
  return cardTable<PokerView, PokerEvent>(tools, rules).wrap({
    draw(p) { const q = now = props(p); return { felt: felt(q), me: mine(q), bar: bar(q), odds: ui.odds ? odds(q.v) : '' }; },
    drawn() { const v = now!.v; document.getElementById('me')!.classList.toggle('out', v.me !== null && v.phase === 'playing' && v.seats[v.me.seat]!.status === 'folded'); paint(); },
    news: p => { const q = props(p); return play(q.before, q.v); },
    turned() { ui.picked.clear(); ui.raising = null; },
    on: {
      odds: () => { ui.odds = !ui.odds; redraw(); }, rebuy: () => tools.command({ type: 'rebuy' }),
      fold: () => act({ type: 'fold' }), call: () => act({ type: legal().check ? 'check' : 'call' }),
      openraise: () => { ui.raising = legal().raise!.min; redraw(); }, noraise: () => { ui.raising = null; redraw(); },
      amount: el => { ui.raising = +el.dataset.n!; redraw(); }, raise: () => act({ type: 'raiseTo', amount: ui.raising! }), allin: () => act({ type: 'raiseTo', amount: legal().raise!.max }),
      pick: el => { const i = +el.dataset.i!, max = legal()?.discard ?? 0; if (ui.picked.has(i)) ui.picked.delete(i); else if (ui.picked.size < max) ui.picked.add(i); else tools.toast(`${max}장까지 바꿀 수 있어요`); redraw(); document.querySelector<HTMLElement>(`[data-do=pick][data-i="${i}"]`)?.focus(); },
      discard: () => act({ type: 'discard', cards: [...ui.picked] }),
    },
    input(el) { if (el.id !== 'amount') return; ui.raising = +el.value; document.getElementById('confirm')!.textContent = raiseLabel(ui.raising, legal().raise!.max, now!.v.seats.every(x => !x?.bet)); return 'bar'; },
    close: stop,
  });
}
export const pokerScreen: GameScreen<Settings, PokerView> = {
  id: 'poker', v: 1, name: '포커', title: s => SHORT[s.variant], summary: s => `${s.small}/${s.big}`, fields, open, help: p => help(merge(p.room, p.view)),
  frame: '<div class="felt"><div id="felt"></div><div id="fx" aria-hidden="true"></div><div class="float"><div id="odds"></div><div id="ask"></div></div></div><div class="me" id="me" data-spot="me"></div><div class="bar" id="bar"></div>' + fxLayer,
  record: v => `지금까지 손익 <b>${signed(v.net)}</b>`, myTurn: v => v.legal?.discard != null ? '내 차례예요. 버릴 카드를 고르세요.' : '내 차례예요.',
  results: ({ standings }: Results) => `<ol>${standings.map(s => `<li><b>${esc(s.name)}</b><span class="net ${s.net > 0 ? 'plus' : ''}">${signed(s.net)}</span>
    <span class="hint">${s.level ? `AI ${LEVEL[s.level]}, ` : ''}${num(s.hands)}판</span>${s.brain ? `<div class="traits">${traits(s.brain).map(t => `<div>${t.label}<div class="meter"><i style="width:${Math.round(t.at * 100)}%"></i></div></div>`).join('')}</div>` : ''}</li>`).join('')}</ol>`,
};
