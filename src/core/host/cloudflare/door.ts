// 방을 만들 수 있는 사람을 가린다. 암호를 정하지 않았으면 열어 두지 않고 닫는다.
import type { RoomDoor } from '../../contracts/index.ts';
import { policy } from '../../policy/index.ts';

/** LOCAL_OPEN은 `npm run dev`가 실행할 때만 넣는다. 설정 파일에 없으니 배포에는 실리지 않는다 */
export interface DoorEnv { ROOM_KEY?: string; LOCAL_OPEN?: string }
export const doorOf = (env: DoorEnv): RoomDoor => env.ROOM_KEY && env.ROOM_KEY.length >= policy.door.keyLength ? 'key' : !env.ROOM_KEY && env.LOCAL_OPEN === 'yes' ? 'open' : 'closed';

async function sameText(a: string, b: string) { // 길이와 내용이 시간으로 새지 않게 해시끼리, 끝까지 비교한다
  const [x, y] = await Promise.all([a, b].map(async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))));
  let diff = 0; for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i]; return diff === 0;
}
export async function mayCreate(env: DoorEnv, key: string | undefined): Promise<boolean> {
  const door = doorOf(env); return door === 'open' || (door === 'key' && await sameText(key ?? '', env.ROOM_KEY!));
}
/** 크기를 밝히지 않았거나 너무 큰 요청은 읽지 않는다 */
export const smallBody = (headers: Headers) => { const n = Number(headers.get('content-length') ?? NaN); return n > 0 && n <= policy.door.bodyBytes; };
