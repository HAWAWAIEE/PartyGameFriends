// 멀리 있는 친구와 하는 방 서버의 시작점. wrangler.jsonc가 이 파일을 부른다.
import { roomClass, roomServer } from '../core/host/cloudflare/worker.ts';
import { games } from './games.ts';

/** 실시간 게임은 방장 기기에서 돌아야 해서 여기에는 담지 않는다 */
export const Room = roomClass(games.filter(g => !g.live));
export default roomServer;
