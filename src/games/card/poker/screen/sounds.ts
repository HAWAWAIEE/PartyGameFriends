// 포커의 소리
import { addSounds, bell, drum, ring } from '../../../../core/screen/index.ts';
import type { PokerEvent } from '../contracts.ts';

export type Sound = 'raise' | 'allIn' | 'call' | 'check' | 'fold' | 'chip';
addSounds({
  // 띠링
  'poker.raise': { long: .75, peak: .5, tones: [...bell(0, 1319), ...bell(.085, 1976, 1.1)], hiss: [] },
  'poker.allIn': { long: 1.1, peak: .6, tones: [...bell(0, 1319), ...bell(.085, 1661), ...bell(.17, 1976), ...bell(.255, 2637, 1.2)], hiss: [] },
  // 통. 휴대폰 스피커는 아주 낮은 소리를 못 내서, 조금 높은 울림을 함께 넣는다
  'poker.call': { long: .3, peak: .75, tones: [{ at: 0, hz: 587, fade: .065, loud: 1, soft: .002 }, { at: 0, hz: 1174, fade: .03, loud: .4, soft: .002 }, { at: 0, hz: 1762, fade: .012, loud: .2 }], hiss: [] },
  // 착. 짧고 밝게 한 번. 잡음은 닿는 순간에만 있고 꼬리가 없다. 높이도 떨어뜨리지 않는다
  'poker.check': { long: .11, peak: .55, tones: [{ at: 0, hz: 2300, fade: .008, loud: .8 }, { at: 0, hz: 3500, fade: .005, loud: .5 }, { at: 0, hz: 950, fade: .012, loud: .55 }], hiss: [{ at: 0, low: .6, fade: .0055, loud: .9 }] },
  // 둥. 중저음에서 저음으로 한 번, 짧고 조금 무겁게. 폰 스피커가 못 내는 낮은 울림은 두세 배 높이의 배음이 대신 들려준다
  'poker.fold': { long: .4, peak: .8, tones: drum(0, 175, 110, .1, 1), hiss: [] },
  // 칩 하나. 여러 개가 이어지면 차라락이 된다
  'poker.chip': { long: .09, peak: .32, tones: [{ at: 0, hz: 3150, fade: .013, loud: 1 }, { at: 0, hz: 4720, fade: .009, loud: .8 }, { at: 0, hz: 6900, fade: .005, loud: .5 }, { at: .011, hz: 3600, fade: .008, loud: .45 }], hiss: [{ at: 0, low: .8, fade: .003, loud: .5 }] },
});
/** 이 일에 어울리는 소리 */
export const soundOf = (e: PokerEvent): Sound | null => e.type !== 'acted' ? null : e.allIn && e.move !== 'fold' ? 'allIn' : e.move === 'bet' || e.move === 'raise' ? 'raise' : e.move;
export const sound = (s: Sound, speed = 1) => ring(`poker.${s}`, speed);
export const clink = () => sound('chip', .88 + Math.random() * .3);
