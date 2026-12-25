// 쉬지 않고 움직이는 게임의 규격. 세계는 방장 기기 한 곳에서만 움직이고, 모두는 그 장면을 받아 그린다.
// 방(room)에는 판의 시작과 끝만 알린다. 자리, 초대, 결과, 다음 판은 다른 게임과 똑같다.
import { z } from 'zod';
import { IllegalAction, type Acted, type Bot, type Random, type Round, type Seat, type Who } from './game.ts';

export interface LiveWorld<I = unknown> {
  /** 누른 것 하나. 받은 순서대로 온다 */
  input(seat: Seat, i: I): void;
  /** 화면을 떠난 사람. 돌아올 때까지 AI가 대신 한다 */
  away(seat: Seat, yes: boolean): void;
  /** 한 칸 움직인다. 그릴 것이 바뀌었으면 true */
  step(): boolean;
  /** 지금 장면. 앞의 장면을 놓쳤어도 이것 하나로 다 그릴 수 있어야 한다. 모두가 같은 것을 보니 비밀을 담지 않는다 */
  frame(): unknown;
  /** 끝났으면 결과. 마지막 장면을 볼 틈은 게임이 정한다 */
  outcome(): unknown | null;
}
export interface LiveGame<S = any, I = any> {
  /** 1초에 움직이는 횟수 */
  readonly hz: number;
  readonly input: z.ZodType<I>;
  begin(o: { seats: (Who & { bot: Bot<any> | null })[]; settings: S; random: Random }): LiveWorld<I>;
}
/** 방이 보는 한 판. 결과가 올 때까지 기다리기만 한다. 방장이 페이지를 다시 열면 이 판을 처음부터 다시 한다 */
export class LiveRound<O = unknown> implements Round<never, never> {
  #s: { seats: Seat[]; outcome: O | null };
  constructor(s: { seats: Seat[]; outcome: O | null }) { this.#s = structuredClone(s); }
  turn() { return this.#s.outcome ? null : { seats: [...this.#s.seats], live: true as const }; }
  alive() { return [...this.#s.seats]; }
  act(): Acted<never> { throw new IllegalAction('live'); }
  giveUp(): never { throw new IllegalAction('live'); }
  save() { return structuredClone(this.#s); }
  finish(outcome: unknown) { this.#s.outcome = outcome as O; }
  get outcome() { return this.#s.outcome; }
}

/** 실시간 게임이 GameLogic에 넣을, 언제나 똑같은 부분 */
export const liveParts = {
  start: (_: unknown, o: { seats: Who[] }) => ({ round: new LiveRound<any>({ seats: o.seats.map(s => s.seat), outcome: null }), events: [] as never[] }),
  resume: (saved: unknown) => new LiveRound<any>(saved as { seats: Seat[]; outcome: unknown }),
  decide: (): never => { throw new IllegalAction('live'); },
};

// ---------- 오가는 말. 빠르지만 가끔 사라지는 통로로 다닌다 ----------
const liveUp = z.object({
  type: z.literal('live'), run: z.number().int(),
  /** i의 첫 번째가 이 판에서 몇 번째로 누른 것인지. 받았다는 답이 올 때까지 거듭 보낸다 */
  n: z.number().int().min(1), i: z.array(z.unknown()).max(8),
  /** 화면을 떠났다. 메뉴를 열었거나 다른 앱을 보는 중 */
  off: z.boolean(),
});
export type LiveUp = z.infer<typeof liveUp>;
export interface LiveDown<F = unknown> {
  type: 'live';
  /** 세계마다 다른 번호. 방장이 페이지를 다시 열면 같은 판이라도 새로 시작하니 번호가 바뀐다 */
  run: number; tick: number;
  /** 0보다 크면 멈춰 있다. 이만큼(ms) 뒤에 움직인다. wait는 누가 돌아오기를 기다리는 중 */
  hold: number; wait: boolean;
  /** 여기까지 받았다 */
  ack: number; data: F;
}
export function parseLive(raw: string): LiveUp | null { if (!raw.startsWith('{"type":"live"')) return null; try { return liveUp.safeParse(JSON.parse(raw)).data ?? null; } catch { return null; } }

// ---------- 손짓: 지금 무엇을 만지고 있는지. 판과 상관없이 보여 주기만 한다. 사라지거나 늦어도 괜찮다 ----------
const signUp = z.object({ type: z.literal('sign'), round: z.number().int(), turn: z.number().int(), n: z.number().int(), data: z.unknown() });
/** data가 null이면 손을 뗐다. n은 순서가 바뀌어 온 것을 가려낸다 */
export type SignUp = z.infer<typeof signUp>;
export interface SignDown { type: 'sign'; seat: Seat; round: number; turn: number; n: number; data: unknown }
export function parseSign(raw: string): SignUp | null { if (raw.length > 400 || !raw.startsWith('{"type":"sign"')) return null; try { return signUp.safeParse(JSON.parse(raw)).data ?? null; } catch { return null; } }
