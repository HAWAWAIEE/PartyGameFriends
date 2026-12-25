// 손패가 얼마나 센지 어림한다: 시작 손패 순위표와, 남은 카드를 여러 번 나눠 보는 승률 계산
import type { Card, Random } from '../contracts.ts';
import { policy } from '../policy.ts';
import { DECK, SUITS, rankOf, score } from '../rules/index.ts';

/** 처음 쓸 때 한 번만 만든다. 홀덤만 치면 드로우 표는 만들지 않는다 */
const lazy = <T>(make: () => T) => { let v: T | undefined; return () => (v ??= make()); };

// ---------- 홀덤: Chen 공식으로 매긴 순위. 0이 가장 센 손패 ----------
const holdemPct = lazy(() => {
  const all: [Card, Card, number][] = [], pct = new Map<string, number>();
  for (let i = 0; i < 52; i++) for (let j = i + 1; j < 52; j++) all.push([DECK[i], DECK[j], chen(DECK[i], DECK[j])]);
  all.sort((p, q) => q[2] - p[2]).forEach(([a, b], i) => { pct.set(a + b, i / all.length); pct.set(b + a, i / all.length); });
  return pct;
});
function chen(a: Card, b: Card): number {
  let x = rankOf(a), y = rankOf(b); if (x < y) [x, y] = [y, x];
  const pt = (r: number) => r === 12 ? 10 : r === 11 ? 8 : r === 10 ? 7 : r === 9 ? 6 : (r + 2) / 2;
  if (x === y) return Math.max(5, pt(x) * 2);
  const gap = x - y - 1;
  return pt(x) + (a[1] === b[1] ? 2 : 0) - [0, 1, 2, 4][Math.min(gap, 3)] - (gap > 3 ? 1 : 0) + (gap <= 1 && x < 10 ? 1 : 0) + y * .01 + x * .02;
}

// ---------- 드로우: 무작위 5장 8,000개를 줄 세운 분포 ----------
const drawTable = lazy(() => {
  let x = 12345; const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647, a: number[] = [];
  for (let t = 0; t < 8000; t++) {
    const d = [...DECK]; for (let i = 0; i < 5; i++) { const j = i + Math.floor(rnd() * (52 - i)); [d[i], d[j]] = [d[j], d[i]]; }
    a.push(score(d.slice(0, 5)));
  }
  return a.sort((p, q) => p - q);
});
function drawPct(h: Card[]): number {
  const t = drawTable(), s = score(h); let lo = 0, hi = t.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] < s) lo = m + 1; else hi = m; }
  const p = lo / t.length; return p > .3 && chooseDiscard(h).length === 1 ? .28 : p; // 4장 플러시나 양방은 10 페어 정도로 친다
}
/** 상위 몇 %인 시작 손패인가 */
export const startingPct = (cards: Card[]): number => cards.length === 2 ? holdemPct().get(cards[0] + cards[1])! : drawPct(cards);

/** 드로우에서 버릴 카드 위치(최대 3장). skill이 낮으면 키커를 붙들거나 안 될 드로우를 쫓는다 */
export function chooseDiscard(hand: Card[], skill = 1, random: Random = () => 0): number[] {
  const v = hand.map(rankOf), all = [0, 1, 2, 3, 4], cnt: Record<number, number> = {}; v.forEach(x => cnt[x] = (cnt[x] || 0) + 1);
  const groups = Object.values(cnt).sort((a, b) => b - a), drop = (keep: number[]) => all.filter(i => !keep.includes(i));
  const bySuit = [...SUITS].map(s => all.filter(i => hand[i][1] === s)).sort((a, b) => b.length - a.length)[0];
  const uniq = [...new Set(v)].sort((a, b) => a - b), sloppy = random() > skill;
  const straight = uniq.length === 5 && (uniq[4] - uniq[0] === 4 || (uniq[4] === 12 && uniq[3] === 3));
  if (bySuit.length === 5 || straight || groups[0] === 4 || (groups[0] === 3 && groups[1] === 2)) return []; // 이미 완성
  if (groups[0] === 3) return drop(all.filter(i => cnt[v[i]] === 3));
  if (groups[0] === 2 && groups[1] === 2) return drop(all.filter(i => cnt[v[i]] === 2));
  if (bySuit.length === 4 && (groups[0] === 1 || Math.max(...v.filter(x => cnt[x] === 2)) < 9)) return drop(bySuit);
  if (groups[0] === 2) {
    const keep = all.filter(i => cnt[v[i]] === 2);
    if (sloppy) keep.push(all.filter(i => cnt[v[i]] === 1).sort((a, b) => v[b] - v[a])[0]);
    return drop(keep);
  }
  for (let k = 0; k < uniq.length - 3; k++) {
    const run = uniq.slice(k, k + 4), gap = run[3] - run[0];
    if ((gap === 3 && run[3] < 12) || (sloppy && gap === 4)) return drop(run.map(x => v.indexOf(x))); // 양방 스트레이트(하수는 가운데 빠진 것도)
  }
  return drop([...all].sort((a, b) => v[b] - v[a]).slice(0, 2)); // 높은 카드 2장
}

/** 덱을 다 섞지 않고 필요한 만큼만 뽑는다 */
function dealer(deck: Card[], random: Random) {
  let k = 0;
  return {
    reset() { k = 0; }, back(n: number) { k -= n; }, left: () => deck.length - k,
    take(n: number): Card[] {
      const out: Card[] = [];
      while (n--) { const j = k + Math.floor(random() * (deck.length - k)); [deck[k], deck[j]] = [deck[j], deck[k]]; out.push(deck[k++]); }
      return out;
    },
  };
}
/** widths[i] = 상대 i가 들고 있을 만한 손패의 범위(상위 비율) */
export function holdemEquity(hole: Card[], board: Card[], widths: number[], random: Random): number {
  const n = policy.bots.samples.holdem, pct = holdemPct(), d = dealer(DECK.filter(c => !hole.includes(c) && !board.includes(c)), random);
  let win = 0;
  for (let t = 0; t < n; t++) {
    d.reset();
    const opp = widths.map(w => { let h = d.take(2), tries = 1; while (pct.get(h[0] + h[1])! > w && tries++ < 12) { d.back(2); h = d.take(2); } return h; });
    const full = [...board, ...d.take(5 - board.length)], mine = score([...hole, ...full]);
    let ties = 1, lost = false;
    for (const o of opp) { const s = score([...o, ...full]); if (s < mine) { lost = true; break; } if (s === mine) ties++; }
    if (!lost) win += 1 / ties;
  }
  return win / n;
}
/** 교환이 끝난 뒤의 승률. read가 높을수록 상대가 바꾼 장수에서 패를 거꾸로 짐작한다 */
export function drawEquity(hand: Card[], opps: { drawn: number | null }[], widths: number[], read: number, random: Random): number {
  const n = policy.bots.samples.draw, d = dealer(DECK.filter(c => !hand.includes(c)), random), mine = score(hand);
  let win = 0;
  for (let t = 0; t < n; t++) {
    d.reset(); let ties = 1, lost = false;
    for (let i = 0; i < opps.length && d.left() >= 8; i++) { // 여덟 명이 다 남으면 마지막 한 명은 셀 카드가 모자란다
      const known = opps[i].drawn !== null && random() < read;
      const fits = (h: Card[]) => drawPct(h) <= widths[i] && (!known || chooseDiscard(h).length === opps[i].drawn);
      let h = d.take(5), tries = 1; while (tries++ < 14 && !fits(h)) { d.back(5); h = d.take(5); }
      const drop = chooseDiscard(h);
      if (known && opps[i].drawn === 0 && drop.length && random() < .8) { // 안 바꾼 상대는 대개 완성된 패
        if (mine > 1600 || random() < .5) { lost = true; break; } continue;
      }
      const s = score(h.filter((_, k) => !drop.includes(k)).concat(d.take(drop.length)));
      if (s < mine) { lost = true; break; } if (s === mine) ties++;
    }
    if (!lost) win += 1 / ties;
  }
  return win / n;
}
