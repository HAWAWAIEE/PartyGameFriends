// AI가 어디로 꺾을지. 사람이 화면에서 보는 것만 쓴다: 몸이 있는 칸과 놓인 것.
import type { Random } from '../../../core/contracts/index.ts';
import { FLIP, FOOD, ICE, type Brain, type Dir } from './contracts.ts';
import { policy } from './policy.ts';
import type { State, World } from './world.ts';

const LOOK = 90;
/** 그 칸으로 갔을 때 움직일 수 있는 자리. 충분하면 다 세지 않는다 */
function room(w: World, from: number, enough: number): number {
  const seen = new Set([from]), next = [from]; for (let i = 0; i < next.length && seen.size < enough; i++) for (let d = 0; d < 4; d++) { const c = w.beside(next[i], d); if (c >= 0 && !w.bodies[c] && !seen.has(c)) { seen.add(c); next.push(c); } } return seen.size;
}
/** 갖고 있는 아이템을 지금 쓸지. 잘하는 AI는 남이 곤란할 때를 기다리고, 못하는 AI는 아무 때나 쓴다 */
export function strike(w: World, me: State, b: Brain, random: Random): boolean {
  if (random() > b.care) return random() < .12; if (w.tick - me.since > policy.holdFor) return true;
  const near = (o: State) => Math.abs(me.body[0] % w.w - o.body[0] % w.w) + Math.abs(Math.floor(me.body[0] / w.w) - Math.floor(o.body[0] / w.w)), others = w.snakes.filter(o => o !== me && o.alive);
  /** 두 칸 안에 벽이나 몸이 있어서 곧 꺾어야 하는 뱀 */
  const tight = others.filter(o => { const one = w.beside(o.body[0], o.dir), two = one < 0 ? -1 : w.beside(one, o.dir); return one < 0 || two < 0 || w.bodies[one] || w.bodies[two]; });
  if (me.held === ICE) return others.some(o => near(o) < 6 && o.body.length >= me.body.length); // 긴 뱀이 바로 옆에 있을 때 달아나거나 앞지른다
  return tight.length >= (me.held === FLIP ? Math.min(2, others.length) : 1);
}
export function steer(w: World, me: State, b: Brain, random: Random): Dir {
  const head = me.body[0], far = (a: number, c: number) => Math.abs(a % w.w - c % w.w) + Math.abs(Math.floor(a / w.w) - Math.floor(c / w.w)), dark = w.tick < me.ink, others = w.snakes.filter(s => s !== me && s.alive);
  // 노릴 곳. 아이템은 먹이보다 값지고, 사냥하는 AI는 남의 꼬리와 앞길도 노린다
  let goal = -1, worth = 0; const aim = (cell: number, value: number) => { const v = value / (far(head, cell) + 1); if (cell >= 0 && v > worth) { worth = v; goal = cell; } };
  if (!dark) w.things.forEach((t, c) => { if (t === FOOD) aim(c, 1); else if (t && !me.held) aim(c, 2.2); }); // 하나 갖고 있으면 더 먹어도 소용없다
  for (const o of others) {
    if (dark || far(head, o.body[0]) > 12) continue; const tail = w.tailFrom(o); if (tail < o.body.length) aim(o.body.at(-1)!, 1.6 * b.hunt);
    let front = o.body[0]; for (let i = 0; i < 3; i++) { const c = w.beside(front, o.dir); if (c < 0) break; front = c; } aim(front, 1.3 * b.hunt);
  }
  const ways = [me.dir, (me.dir + 1) % 4, (me.dir + 3) % 4] as Dir[]; let best: Dir = me.dir, top = -Infinity; const open: Dir[] = [];
  for (const d of ways) {
    const c = w.beside(head, d); let score = random() * .3 + (d === me.dir ? .2 : 0); const who = c < 0 ? 0 : w.bodies[c];
    if (c < 0) score -= 1000; else if (who) {
      const o = w.snakes[who - 1], i = o.body.indexOf(c); if (o !== me && i >= w.tailFrom(o)) score += 9 * b.hunt; else if (o === me && i === me.body.length - 1 && !me.grow) score += 0; else score -= 1000;
    }
    if (score > -500) {
      open.push(d); const enough = Math.min(LOOK, me.body.length * 2 + 8), space = room(w, c, enough); if (space < enough) score -= 60 * b.care * (1 - space / enough); if (goal >= 0) score -= far(c, goal);
      if (w.closing(c)) score -= 30 * b.care; // 곧 벽이 될 곳에서는 나온다
      // 나보다 짧지 않은 뱀의 머리가 바로 옆에 있으면 정면으로 부딪힐 수 있다
      if (others.some(o => o.body.length >= me.body.length && far(o.body[0], c) === 1)) score -= 14 * b.care;
    }
    if (score > top) { top = score; best = d; }
  }
  if (random() < b.slip * (dark ? 5 : 1) && open.length) best = open[Math.floor(random() * open.length)];
  if (w.tick < me.flip && best !== me.dir && random() < .35 - .25 * b.care) best = ((best + 2) % 4) as Dir; // 거꾸로 걸리면 AI도 헷갈린다
  return best;
}
