// 꼬리잡기가 주고받는 데이터의 모양
import { z } from 'zod';
import type { Seat } from '../../../core/contracts/index.ts';

export type { Seat };
/** 0 위, 1 오른쪽, 2 아래, 3 왼쪽 */
export type Dir = 0 | 1 | 2 | 3;
export const settingsSchema = z.object({
  /** death: 박으면 탈락, 끝까지 남으면 이긴다 / score: 시간 안에 점수를 가장 많이 모으면 이긴다 */
  mode: z.enum(['death', 'score']),
  seconds: z.number().int().min(30).max(600), speed: z.enum(['slow', 'mid', 'fast']),
  /** 방해하는 방법. 하나씩 끌 수 있다 */
  bite: z.boolean(), ink: z.boolean(), ice: z.boolean(), flip: z.boolean(),
});
/** turn: 가던 방향에서 왼쪽(-1)이나 오른쪽(1)으로 꺾는다 / use: 갖고 있는 아이템을 쓴다 */
export const inputSchema = z.union([z.object({ turn: z.union([z.literal(-1), z.literal(1)]) }), z.object({ use: z.literal(true) })]);
const row = z.object({ name: z.string(), kind: z.enum(['human', 'ai']), level: z.enum(['low', 'mid', 'high']).nullable(), rounds: z.number(), wins: z.number(), catches: z.number(), best: z.number() }); // best: 점수 내기에서 가장 많이 모은 점수
export const tableSchema = z.object({ tally: z.record(z.string(), row) });

export type Mode = z.infer<typeof settingsSchema>['mode'];
export type Settings = z.infer<typeof settingsSchema>;
export type Input = z.infer<typeof inputSchema>;
export type Table = z.infer<typeof tableSchema>;
export type Row = z.infer<typeof row>;
/** care: 막다른 곳을 피하는 정도 / hunt: 앞을 막거나 꼬리를 노리는 정도 / slip: 잘못 꺾는 정도 */
export interface Brain { care: number; hunt: number; slip: number }

/** 판 위에 놓인 것 */
export const FOOD = 1, INK = 2, ICE = 3, FLIP = 4;
export type Trick = typeof INK | typeof ICE | typeof FLIP;
export type Happened = { id: number; at: number } & (
  | { type: 'pop'; seat: Seat; by: Seat | null }                 // 박아서 터졌다. by는 그 몸의 주인
  | { type: 'bite'; seat: Seat; from: Seat; n: number }          // 꼬리를 뺏었다
  | { type: 'got'; seat: Seat; what: Trick; kept: boolean }      // 아이템을 먹었다. 이미 하나 있으면 새것은 사라진다(kept: false)
  | { type: 'trick'; seat: Seat; what: Trick }                   // 아이템을 썼다
  | { type: 'eat'; seat: Seat });
export interface Snake {
  seat: Seat; alive: boolean; away: boolean; len: number; catches: number; score: number;
  /** 탈락한 때. 아직이면 null */
  out: number | null;
  /** 머리가 있는 칸과, 거기서 꼬리 쪽으로 한 칸씩 가는 방향 */
  head: number; path: string;
  dir: Dir;
  /** 이 때 지금 칸으로 옮겨 왔고, 한 칸에 이만큼 걸린다. 그 전에 꼬리가 있던 칸(자랐으면 null) */
  at: number; per: number; was: number | null;
  /** 갖고 있는 아이템. 없으면 null */
  held: Trick | null;
  /** 이 때까지 걸려 있다 */
  ink: number; ice: number; flip: number;
  /** 터졌으면 다시 나오는 때 */
  back: number;
}
/** t: 이 장면의 때 / left: 점수 내기에서 남은 때 / shut: 벽이 안쪽으로 몇 줄 들어왔는지 / soon: 한 줄 더 들어올 때 */
export interface Frame { t: number; w: number; h: number; left: number | null; shut: number; soon: number | null; over: boolean; snakes: Snake[]; things: [cell: number, kind: number][]; events: Happened[] }
/** lasted: 데스매치에서 버틴 시간(초) */
export interface Score { seat: Seat; score: number; len: number; catches: number; lasted: number; alive: boolean; place: number }
export interface Outcome { mode: Mode; rows: Score[] }
export interface TailsView { scores: Score[] | null; record: { rounds: number; wins: number; catches: number; best: number } }
export interface Results { rows: Row[] }
