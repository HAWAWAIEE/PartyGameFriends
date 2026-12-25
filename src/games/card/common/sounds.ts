// 카드 소리. 도둑잡기와 원카드가 함께 쓴다
import { addSounds, bell, drum, ring } from '../../../core/screen/index.ts';

export type CardSound = 'put' | 'take' | 'hit' | 'call' | 'good' | 'bad';
addSounds({
  // 착. 카드를 내려놓는다
  'card.put': { long: .12, peak: .5, tones: [{ at: 0, hz: 1500, fade: .01, loud: .7 }, { at: 0, hz: 620, fade: .02, loud: .5 }], hiss: [{ at: 0, low: .5, fade: .009, loud: .9 }] },
  // 스윽. 카드를 뽑는다
  'card.take': { long: .16, peak: .3, tones: [{ at: 0, hz: 900, fade: .012, loud: .15 }], hiss: [{ at: 0, low: .75, fade: .045, loud: 1 }] },
  // 쿵. 공격 카드
  'card.hit': { long: .42, peak: .8, tones: drum(0, 210, 120, .11, 1), hiss: [{ at: 0, low: .4, fade: .01, loud: .4 }] },
  // 띵. 누가 원카드를 외쳤다
  'card.call': { long: .5, peak: .5, tones: bell(0, 1760), hiss: [] },
  // 띠리링. 내가 먼저 끝냈다
  'card.good': { long: .95, peak: .55, tones: [...bell(0, 1175), ...bell(.1, 1480), ...bell(.2, 1760, 1.2)], hiss: [] },
  // 두웅. 내가 졌다
  'card.bad': { long: .7, peak: .7, tones: [...drum(0, 196, 185, .14, 1), ...drum(.2, 147, 120, .2, 1.1)], hiss: [] },
});
export const cardSound = (s: CardSound) => ring(`card.${s}`);
