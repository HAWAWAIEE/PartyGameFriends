// 소리. 녹음 파일 없이 파형을 직접 계산한다. 여기는 소리를 내는 장치이고, 어떤 소리를 언제 낼지는 게임이 정한다.
import { store } from './store.ts';

interface Tone { at: number; hz: number; to?: number; fade: number; loud: number; slide?: number; soft?: number }     // 시각, 높이, 끝 높이, 줄어드는 빠르기(초), 크기, 미끄러지는 빠르기, 부드럽게 시작하는 시간
interface Hiss { at: number; low: number; fade: number; loud: number }                  // 이 높이 위의 바람 소리
export const bell = (at: number, hz: number, loud = 1): Tone[] => [{ at, hz, fade: .16, loud }, { at, hz: hz * 2, fade: .08, loud: loud * .35 }, { at, hz: hz * 3.01, fade: .04, loud: loud * .18 }];
export const drum = (at: number, hz: number, to: number, fade: number, loud: number): Tone[] => [[1, 1, 1], [2, .55, .7], [3, .28, .45], [4.1, .1, .2]].map(([k, l, f]) => ({ at, hz: hz * k, to: to * k, fade: fade * f, loud: loud * l, slide: .05, soft: .005 }));
export interface Made { long: number; peak: number; tones: Tone[]; hiss: Hiss[] }
const MADE: Record<string, Made> = {
  // 띠링, 하고 내려가는 초인종. 누가 참가를 청할 때
  knock: { long: 1.2, peak: .55, tones: [{ at: 0, hz: 1568, fade: .3, loud: 1 }, { at: 0, hz: 3136, fade: .12, loud: .3 }, { at: .2, hz: 1245, fade: .38, loud: 1.1 }, { at: .2, hz: 2490, fade: .15, loud: .3 }], hiss: [] },
};
/** 게임이 자기 소리를 올려 둔다. 이름은 '게임.소리'로 지어 서로 겹치지 않게 한다 */
export const addSounds = (sounds: Record<string, Made>) => void Object.assign(MADE, sounds);
/** 파형. 값은 -1에서 1 사이 */
export function wave(sound: string, rate: number): Float32Array<ArrayBuffer> {
  const { long, peak, tones, hiss } = MADE[sound], out = new Float32Array(Math.ceil(long * rate)), ATTACK = .0015;
  for (const t of tones) { let turn = 0; for (let i = Math.floor(t.at * rate); i < out.length; i++) { const s = i / rate - t.at, hz = t.to ? t.to + (t.hz - t.to) * Math.exp(-s / (t.slide ?? .03)) : t.hz; turn += hz / rate; out[i] += Math.sin(2 * Math.PI * turn) * t.loud * Math.min(1, s / (t.soft ?? ATTACK)) * Math.exp(-Math.max(0, s) / t.fade); } }
  let seed = 7; const noise = () => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x40000000 - 1;
  for (const h of hiss) { let last = 0, held = 0; for (let i = Math.floor(h.at * rate); i < out.length; i++) { const s = i / rate - h.at, x = noise(); held = h.low * (held + x - last); last = x; out[i] += held * h.loud * Math.min(1, s / ATTACK) * Math.exp(-Math.max(0, s) / h.fade); } }
  const top = out.reduce((a, b) => Math.max(a, Math.abs(b)), 0), tail = Math.ceil(.01 * rate);
  return out.map((x, i) => x / top * peak * Math.min(1, (out.length - 1 - i) / tail));
}
let ctx: AudioContext | null = null; const ready = new Map<string, AudioBuffer>();
export const soundOn = () => store.get('sound') !== 'off';
export const setSound = (on: boolean) => { store.set('sound', on ? null : 'off'); if (on) wake(); };
/** 브라우저는 한 번 누른 뒤에만 소리를 허락한다 */
export function wake() {
  if (!soundOn() || typeof AudioContext === 'undefined') return;
  ctx ??= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
}
export function ring(sound: string, speed = 1) {
  if (!ctx || ctx.state !== 'running' || !soundOn() || document.hidden) return;
  let b = ready.get(sound); if (!b) { const w = wave(sound, ctx.sampleRate); b = ctx.createBuffer(1, w.length, ctx.sampleRate); b.copyToChannel(w, 0); ready.set(sound, b); }
  const s = ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = speed; s.connect(ctx.destination); s.start();
}
