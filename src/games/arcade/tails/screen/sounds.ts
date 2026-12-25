import { addSounds, bell, drum, ring } from '../../../../core/screen/index.ts';

addSounds({
  // 톡. 먹이를 먹었다
  'tails.eat': { long: .1, peak: .3, tones: [{ at: 0, hz: 880, to: 1320, fade: .03, loud: 1, slide: .02 }], hiss: [] },
  // 냠. 꼬리를 뺏었다
  'tails.bite': { long: .31, peak: .5, tones: [...bell(0, 988), ...bell(.07, 1319)], hiss: [{ at: 0, low: .4, fade: .012, loud: .6 }] },
  // 툭. 내 꼬리를 물렸다
  'tails.ouch': { long: .29, peak: .6, tones: [{ at: 0, hz: 520, to: 240, fade: .09, loud: 1, slide: .06 }], hiss: [{ at: 0, low: .4, fade: .01, loud: .5 }] },
  // 퍽. 누가 터졌다
  'tails.pop': { long: .41, peak: .6, tones: drum(0, 190, 90, .1, 1), hiss: [{ at: 0, low: .3, fade: .05, loud: .8 }] },
  // 또롱. 아이템을 얻었다
  'tails.got': { long: .36, peak: .4, tones: [...bell(0, 1175, .8), ...bell(.06, 1568)], hiss: [] },
  // 뾰로롱. 아이템을 썼다
  'tails.trick': { long: .56, peak: .5, tones: [{ at: 0, hz: 660, to: 1480, fade: .16, loud: 1, slide: .12 }, { at: .1, hz: 990, to: 1980, fade: .14, loud: .5, slide: .12 }], hiss: [] },
  // 띠리링. 1등
  'tails.win': { long: .97, peak: .55, tones: [...bell(0, 1047), ...bell(.1, 1319), ...bell(.2, 1568, 1.2)], hiss: [] },
  'tails.end': { long: .61, peak: .5, tones: bell(0, 784), hiss: [] },
});
export const sound = (s: 'eat' | 'bite' | 'ouch' | 'pop' | 'got' | 'trick' | 'win' | 'end') => ring(`tails.${s}`);
