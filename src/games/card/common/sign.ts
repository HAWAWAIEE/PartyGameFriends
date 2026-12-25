// 카드를 만지는 손짓의 모양. 화면 크기가 달라도 같은 뜻이 되게 비율로 적는다.
// 위치만 있고 카드가 무엇인지는 넣을 칸이 없다. 그래서 고쳐 보내도 숨긴 카드가 새지 않는다.
import { z } from 'zod';

const near = z.number().min(-4).max(4);
export const cardSign = z.strictObject({
  z: z.enum(['fan', 'hand', 'deck']),        // 어디의 카드인지: 가운데 펼친 패, 자기 손, 더미
  i: z.number().int().min(0).max(53),        // 몇 번째인지
  h: z.boolean(),                            // 집어 들었는지. 아니면 손만 대고 있다
  t: z.number().min(0).max(1),               // 놓을 자리까지 얼마나 갔는지
  x: near, y: near,                          // 그 길에서 벗어난 만큼. 카드 너비가 1
});
export type CardSign = z.infer<typeof cardSign>;
