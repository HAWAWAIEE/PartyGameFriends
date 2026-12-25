// 방이 바깥 세계에 부탁하는 일의 전부. 접속 방식을 바꾸려면 이 인터페이스만 새로 구현하면 된다.
import type { CloseReason, Random, RoomSetup, RoomSnapshot, ServerMessage } from '../contracts/index.ts';

export type ConnId = string;
/** 연결에 붙여 두는 이름표. held는 방장의 확인을 기다리는 새 기기 */
export interface ConnTag { member: string; held: boolean }

export interface RoomAdapter {
  // 접속
  send(conn: ConnId, message: ServerMessage): void;
  close(conn: ConnId, reason: CloseReason): void;
  /** 살아 있는 연결과 이름표. 실행 환경이 잠들었다 깨도 연결이 살아 있다면 이름표도 남아 있어야 한다 */
  connections(): { conn: ConnId; tag: ConnTag | null }[];
  setTag(conn: ConnId, tag: ConnTag | null): void;
  // 저장: 한 번에 전부 저장되거나, 전혀 안 되거나
  /** 저장한 그대로. 모양 검사는 공통 부분이 한다 */
  load(): Promise<unknown>;
  commit(next: RoomSnapshot): Promise<void>;
  destroy(): Promise<void>;
  // 시간과 난수
  now(): number;
  /** 하나만 기억하면 된다. 새로 부르면 앞의 것을 덮어쓴다. 적어도 한 번 깨워 준다 */
  wakeAt(time: number | null): Promise<void>;
  /** 예측할 수 없는 난수 */
  random: Random;
  /** 방이 바뀌어 모두에게 보낸 뒤마다. 실시간 게임을 돌리는 환경만 쓴다 */
  changed?(r: RoomSnapshot | null): void;
}
/** 어댑터가 불러 주는 쪽. 겹쳐 불러도 안에서 한 줄로 세운다 */
export interface RoomHost {
  create(o: RoomSetup & { roomId: string }): Promise<{ member: string; secret: string }>;
  exists(): Promise<boolean>;
  /** 새 연결이 붙을 때마다. 초대를 내밀지 않고 쌓이는 연결을 정리한다 */
  onOpen(conn: ConnId): Promise<void>;
  onMessage(conn: ConnId, raw: string): Promise<void>;
  onClose(conn: ConnId): Promise<void>;
  onWake(): Promise<void>;
  /** 실시간으로 하던 판의 결과 */
  finish(round: number, outcome: unknown): Promise<void>;
}
