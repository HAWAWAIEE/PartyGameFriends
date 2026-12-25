import type { Mode } from './contracts.ts';

/** 방향 번호(위, 오른쪽, 아래, 왼쪽)대로 한 칸 간 만큼 */
export const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
interface Runner { len: number; catches: number; score: number; out: number | null }
/** 앞선 순서. 데스매치는 오래 버틴 쪽, 점수 내기는 점수. 0이면 비긴 것 */
export const ahead = (mode: Mode) => (a: Runner, b: Runner): number => mode === 'death' ? (b.out ?? Infinity) === (a.out ?? Infinity) ? b.len - a.len : (b.out ?? Infinity) > (a.out ?? Infinity) ? 1 : -1 : b.score - a.score || b.catches - a.catches;
