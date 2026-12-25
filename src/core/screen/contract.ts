// 게임의 화면 쪽이 지킬 규격. 첫 화면, 메뉴, 접속, 초대는 코어가 그리고, 게임은 테이블만 그린다.
import type { HostPanel, MemberView, RoomView } from '../contracts/index.ts';

/** 설정 한 줄. 첫 화면과 메뉴가 이것만 보고 그리니, 게임마다 화면을 따로 만들지 않는다 */
export interface Field<S> {
  /** 첫 화면이 이미 쓰는 이름(mode, friends, near, far, game, size, levels, edit)은 안 된다 */
  key: string; label: string;
  /** 있으면 방을 만들 때 한 화면을 써서 묻는다. 없으면 마지막 확인 화면과 메뉴에서만 고친다 */
  ask?: string;
  /** 인원보다 먼저 묻는다 */
  first?: boolean;
  /** 다른 설정에 따라 쓸모가 없을 때는 묻지도 보이지도 않는다 */
  when?(s: S): boolean;
  choices(s: S): readonly (readonly [k: string, title: string, sub?: string])[];
  get(s: S): string; set(s: S, k: string): S;
  /** 메뉴에서 바꿀 때 덧붙일 말 */
  note?: string;
}
export interface Shot<V> { room: RoomView; view: V }
export interface Shown<V> extends Shot<V> {
  m: MemberView; host: HostPanel | null; solo: boolean; online: boolean;
  /** 바로 앞에 받은 화면. 새로 생긴 것을 움직일 때 쓴다 */
  before: Shot<V> | null;
  /** 방의 시계와 이 기기의 시계의 차이 */
  clockOffset: number;
}
export interface Tools {
  act(action: object): void;
  /** 차례와 상관없는 그 게임만의 일 */
  command(command: object): void;
  redraw(): void; toast(text: string): void;
  /** 실시간 게임만 쓴다 */
  live: LiveFeed;
  /** 지금 만지고 있는 것을 서로 보여 준다. 규칙 쪽에 sign이 있는 게임만 */
  signs: SignFeed;
}
export interface SignFeed {
  /** 내가 만지는 것. 움직일 때마다 불러도 된다. 손을 떼면 null */
  show(data: object | null): void;
  /** 지금 남들이 만지는 것 */
  all<S>(): { seat: number; data: S }[];
}
export interface LiveFeed {
  /** 누른 것을 방장에게 보낸다. 중간에 사라져도 다시 보내니 한 번만 부르면 된다 */
  press(input: object): void;
  /** 지금 그릴 장면. 화면을 그릴 때마다 부른다. 아직 없으면 null */
  now<F>(): LiveScene<F> | null;
}
export interface LiveScene<F> {
  data: F;
  /** 지금 보여 줄 시각. 칸과 칸 사이의 소수도 나온다. 늦게 오는 장면을 기다리느라 방장보다 조금 뒤다 */
  tick: number;
  /** 0보다 크면 멈춰 있고, 이만큼(ms) 뒤에 움직인다. wait는 누가 돌아오기를 기다리는 중 */
  hold: number; wait: boolean;
}
/** 방 하나를 보고 있는 동안의 게임 화면. 화면에만 있는 상태(고른 카드 등)는 이 안에 둔다 */
export interface Playing<V> {
  /** 구역 이름마다 그릴 HTML. 바뀐 구역만 새로 쓴다 */
  draw(p: Shown<V>): Record<string, string>;
  /** 그린 뒤마다 */
  drawn?(p: Shown<V>): void;
  /** 새 소식이 올 때마다 한 번. 연출과 소리. 다 끝날 때까지 걸리는 시간(ms)을 돌려주면 참가 요청이 그 뒤에 뜬다 */
  news?(p: Shown<V>): number;
  /** 차례가 바뀌었다. 고르던 것을 지운다 */
  turned?(p: Shown<V>): void;
  on: Record<string, (el: HTMLElement) => void>;
  /** 화면을 직접 고쳤으면, 다음에 새로 그릴 구역의 이름을 돌려준다 */
  input?(el: HTMLInputElement): string | void;
  /** 이 테이블을 떠날 때. 남은 타이머를 치운다 */
  close?(): void;
}
export interface GameScreen<S = any, V = any> {
  id: string; v: number; name: string;
  /** 위쪽 줄의 굵은 글자와, 판 번호 옆에 붙일 말 */
  title(settings: S): string; summary?(settings: S): string;
  fields: readonly Field<S>[];
  /** 테이블의 뼈대. 구역은 id로 나누고, 참가 요청이 뜰 곳에 id="ask"를 둔다 */
  frame: string;
  open(tools: Tools): Playing<V>;
  help(p: Shown<V>): string;
  /** 메뉴에 보일 내 전적 */
  record?(view: V): string;
  /** 끝낸 뒤의 결과. 게임을 여럿 했으면 차례로 놓인다 */
  results(outcome: any): string;
  /** 내 차례일 때 읽어 줄 말 */
  myTurn?(view: V): string;
}
/** 고르는 화면에서 게임을 묶는 단위 */
export interface GameGroup { name: string; games: readonly GameScreen[] }
