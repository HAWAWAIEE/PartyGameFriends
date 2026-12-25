// 포커에서만 쓰는 말과 그림
import { num, svgIcon } from '../../../../core/screen/index.ts';
import type { Brain, Game, PokerEvent } from '../contracts.ts';

export const GAME: Record<Game, string> = { holdem: '텍사스 홀덤', draw: '파이브 카드 드로우' };
export const SHORT: Record<Game, string> = { holdem: '홀덤', draw: '드로우' };
export const HAND = svgIcon('<rect x="4" y="6" width="9" height="13" rx="1.8" transform="rotate(-13 8.5 12.5)"/><path d="M13.2 5.2l4.9 1.1a1.8 1.8 0 0 1 1.4 2.2l-2.2 9.4a1.8 1.8 0 0 1-2.2 1.4l-.6-.1"/>');

/** 이 자리가 이번 단계에서 마지막으로 한 일 */
export function lastMove(log: PokerEvent[], seat: number): { text: string; hot: boolean } | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (e.type === 'streetOpened' && e.street !== 'showdown') return null;
    if (!('seat' in e) || e.seat !== seat) continue;
    if (e.type === 'drew') return { text: e.count ? `${e.count}장 바꿈` : '그대로', hot: false };
    if (e.type === 'blind') return { text: `블라인드 ${num(e.put)}`, hot: false };
    if (e.type === 'acted') {
      if (e.move === 'fold') return { text: '폴드', hot: false };
      if (e.move === 'check') return { text: '체크', hot: false };
      const verb = { call: '콜', bet: '베팅', raise: '레이즈' }[e.move];
      return { text: e.allIn ? `올인 ${num(e.total)}` : `${verb} ${num(e.total)}`, hot: e.allIn || e.move !== 'call' };
    }
  }
  return null;
}
/** 성향을 말로. 같은 실력대 안에서가 아니라 전체에서 본 위치로 말한다 */
export function traits(b: Brain): { label: string; at: number }[] {
  return [
    { label: b.style.loose > .4 ? '아무 패나 침' : b.style.loose < .25 ? '골라서 침' : '적당히 참여', at: Math.min(1, b.style.loose / .75) },
    { label: b.style.aggr > .65 ? '자주 올림' : b.style.aggr < .4 ? '주로 콜' : '반반', at: Math.min(1, b.style.aggr / .9) },
    { label: b.style.bluff > .18 ? '허세 많음' : b.style.bluff < .07 ? '정직함' : '가끔 허세', at: Math.min(1, b.style.bluff / .35) },
  ];
}
