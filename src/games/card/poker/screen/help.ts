// 도움말(족보 순위, 하는 법, 말뜻)과, 내 패의 가까운 족보. 확률은 방이 세어 보낸 것을 보여 주기만 한다.
import { esc } from '../../../../core/screen/index.ts';
import { card, gap } from '../../common/screen.ts';
import type { Game, HandKind, NearKind, PlayerView } from '../contracts.ts';

/** 센 것부터. 예시는 made개까지가 족보를 이루는 카드 */
const KINDS: { kind: HandKind; name: string; how: string; cards: string; made: number }[] = [
  { kind: 'royal', name: '로열 플러시', how: '같은 무늬로 10, J, Q, K, A', cards: 'Ts Js Qs Ks As', made: 5 },
  { kind: 'straightFlush', name: '스트레이트 플러시', how: '같은 무늬로 숫자 다섯 개가 이어짐', cards: '5h 6h 7h 8h 9h', made: 5 },
  { kind: 'quads', name: '포카드', how: '같은 숫자 네 장', cards: '9s 9h 9d 9c Kd', made: 4 },
  { kind: 'full', name: '풀하우스', how: '같은 숫자 세 장과 두 장', cards: 'Qs Qh Qd 4c 4s', made: 5 },
  { kind: 'flush', name: '플러시', how: '무늬가 모두 같음', cards: 'Ad Jd 8d 6d 2d', made: 5 },
  { kind: 'straight', name: '스트레이트', how: '숫자 다섯 개가 이어짐', cards: '4c 5d 6s 7h 8c', made: 5 },
  { kind: 'trips', name: '트리플', how: '같은 숫자 세 장', cards: '7s 7h 7c Kd 2s', made: 3 },
  { kind: 'twoPair', name: '투페어', how: '같은 숫자 두 장이 두 쌍', cards: 'Jh Jc 5s 5d 9c', made: 4 },
  { kind: 'pair', name: '원페어', how: '같은 숫자 두 장', cards: 'Th Ts Ac 6d 3h', made: 2 },
  { kind: 'high', name: '하이카드', how: '아무것도 아니면 가장 높은 카드', cards: 'Ah Qc 9s 5d 3c', made: 1 },
];
const nameOf = (k: HandKind) => KINDS.find(x => x.kind === k)!.name;
const row = (cards: string) => `<div class="mini">${cards}</div>`;
const percent = (p: number) => p >= .995 ? '99%' : `${Math.round(p * 100)}%`;

const near = (n: NearKind) => `<li><b>${nameOf(n.kind)}<span class="hidden-text">, ${n.need}장 더 필요</span></b>${row(n.have.map(c => card(c, 'made')).join('') + gap.repeat(n.need))}<strong>${percent(n.chance)}</strong></li>`;
/** 내 패 옆 버튼으로 여닫는 작은 창. 내 카드와 아래 버튼을 가리지 않아서, 켜 둔 채로 칠 수 있다 */
export function odds(v: PlayerView): string {
  const me = v.me, list = v.phase === 'playing' ? me?.near ?? [] : [];
  const title = me?.cards.length && me.rank ? `지금은 ${esc(me.rank)}` : '아직 카드가 없어요';
  const why = v.phase !== 'playing' || !me?.cards.length ? '카드를 받으면 가까운 족보를 보여 드려요.' : v.seats[me.seat]?.status === 'folded' ? '이번 판은 접었어요.'
    : v.street === 'river' || v.street === 'postdraw' ? '더 받을 카드가 없어서, 이 패로 겨뤄요.' : '지금 패보다 나아질 가능성이 아주 작아요.';
  return `<section class="odds" aria-label="가까운 족보와 확률"><header><h3>${title}</h3><button class="quiet small" data-do="odds">닫기</button></header>
    ${list.length ? `<ul class="near">${list.map(near).join('')}</ul><p class="hint">${v.game === 'holdem' ? '공용 카드가 다 열렸을 때' : '보이는 카드만 남기고 바꿨을 때'} 그 족보일 확률이에요.</p>` : `<p class="hint">${why}</p>`}</section>`;
}
const RULES: Record<Game, string[]> = {
  holdem: ['내 카드 두 장을 받아요. 나만 볼 수 있어요.', '가운데에 모두가 같이 쓰는 카드가 세 장, 한 장, 한 장 순서로 열려요.', '카드가 열릴 때마다 베팅해요.', '내 두 장과 가운데 다섯 장, 모두 일곱 장에서 가장 좋은 다섯 장으로 겨뤄요.'],
  draw: ['카드 다섯 장을 받아요. 나만 볼 수 있어요.', '한 번 베팅해요.', '마음에 안 드는 카드를 세 장까지 바꿔요.', '한 번 더 베팅하고, 남은 사람끼리 다섯 장으로 겨뤄요.'],
};
const WORDS: [string, string][] = [
  ['체크', '칩을 안 걸고 차례를 넘겨요. 앞에서 아무도 안 걸었을 때만 돼요.'], ['콜', '앞사람이 건 만큼 똑같이 내요.'], ['베팅, 레이즈', '칩을 걸거나 더 올려요. 다른 사람은 따라 내거나 접어야 해요.'],
  ['폴드', '이번 판을 접어요. 이미 낸 칩은 돌려받지 못해요.'], ['올인', '가진 칩을 모두 걸어요.'], ['블라인드', '판마다 두 사람이 먼저 내는 칩이에요. 차례로 돌아가요.'],
];
export function help(v: PlayerView): string {
  return `<section class="stackv"><h3>족보, 센 순서대로</h3><ol class="kinds">${KINDS.map(k => `<li><div><b>${k.name}</b><span>${k.how}</span></div>${row(k.cards.split(' ').map((c, i) => card(c, i < k.made ? '' : 'dim')).join(''))}</li>`).join('')}</ol>
      <p class="hint">족보가 같으면 더 높은 숫자가 이겨요. A가 가장 높고, 무늬끼리는 순서가 없어요.</p></section>
    <section class="stackv"><h3>${v.game === 'holdem' ? '홀덤' : '드로우'} 하는 법</h3><ol class="steps">${RULES[v.game].map(t => `<li>${t}</li>`).join('')}</ol><p class="hint">다른 사람이 모두 접으면 패와 상관없이 이겨요.</p></section>
    <section class="stackv"><h3>버튼과 말뜻</h3><dl>${WORDS.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl></section>`;
}
