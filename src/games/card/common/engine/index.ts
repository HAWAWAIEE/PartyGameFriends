// 카드 엔진. 끌고, 놓고, 날리고, 뒤집고, 남의 손을 보여 주는 일을 카드 게임이 모두 여기에 맡긴다.
// 게임은 CardRules에 "무엇을 어디로 끌 수 있고, 놓으면 무엇을 하고, 어떤 일이 있었는지"만 적는다. 규칙은 방이 판단하고, 여기는 보여 주기만 한다.
import type { Playing, Shown, Tools } from '../../../../core/screen/index.ts';
import type { CardSign } from '../sign.ts';
import { feel as usual, type Feel } from './feel.ts';
import { calm, Flights, type Move } from './fly.ts';
import { muse, type Musing } from './idle.ts';
import { boxOf, find, homeOf, inside, survey, type Box, type Shift } from './spots.ts';

export type { Move } from './fly.ts';
export type { Musing } from './idle.ts';
export type { Feel } from './feel.ts';

export interface Grip {
  /** 놓을 자리. null이면 들고 흔들 수만 있고, 놓으면 제자리로 온다 */
  to: string | null;
  /** 남에게 보일 이름. 손에 든 순서가 무엇을 들었는지 알려 주는 게임이면, 여기서 섞은 번호를 준다 */
  z: CardSign['z']; i: number;
}
/** 남의 손짓이 내 화면의 어디에 해당하는지 */
export interface Seen { at: string; to: string | null; /** 같이 움직일 카드. 뽑히는 사람의 손패처럼 */ also?: string | null }
export interface CardRules<V, E> {
  /** data-grip 이름의 카드를 지금 만질 수 있는지. 못 만지면 null */
  grip?(p: Shown<V>, name: string): Grip | null;
  /** 놓을 자리에 놓았다. 아직 정할 것이 남았으면 'hold'를 돌려주고, 카드는 그 자리에서 기다린다 */
  drop?(name: string): 'hold' | void;
  /** 끌지 않고 톡 눌렀다 */
  tap?(name: string): void;
  /** 놓을 자리가 없는 카드를 위나 아래로 끌었다 놓았다 */
  tease?(name: string, up: boolean): void;
  seen?(p: Shown<V>, seat: number, sign: CardSign): Seen | null;
  /** 지금 고민하고 있을 AI */
  musing?(p: Shown<V>): Musing[];
  /** 방금 일어난 일을 카드의 움직임으로. fresh는 새 판을 막 받았을 때 */
  moves(p: Shown<V>, events: E[], fresh: boolean): Move[];
  /** 방금 섞인 카드의 이름 앞부분 */
  mixed?(p: Shown<V>, events: E[]): string[];
  feel?: Partial<Feel>;
}
export interface CardTable<V> {
  /** 게임의 화면에 엔진을 씌운다 */
  wrap(play: Playing<V>): Playing<V>;
  /** 'hold'로 기다리던 카드를 돌려놓는다 */
  back(): void;
  /** 'hold'로 기다리던 카드를 이제 보냈다 */
  sent(): void;
}
interface Drag { id: number; name: string; grip: Grip; sx: number; sy: number; x: number; y: number; at: number; touch: boolean; far: number; mode: 'browse' | 'tease' | 'held' | 'wait' | 'home'; home: Box; ghost: Ghost | null; until: number }
interface Ghost { el: HTMLElement; x: number; y: number; tilt: number }
interface Other { ghost: Ghost; home: Box; at: string; i: number; live: boolean }

const layerOf = () => document.getElementById('cardfx'), cut = (n: number) => Math.round(n * 100) / 100, clamp = (n: number, m: number) => Math.max(-m, Math.min(m, n));
/** 내 자리면 'me', 아니면 'seat:번호' */
export const seatSpot = (p: Shown<unknown>, seat: number) => seat === p.room.me ? 'me' : `seat:${seat}`;

export function cardTable<V, E = unknown>({ signs }: Tools, rules: CardRules<V, E>): CardTable<V> {
  const F: Feel = { ...usual, ...rules.feel }, flights = new Flights(F), others = new Map<number, Other>(), dressed = new Map<HTMLElement, string>();
  let now: Shown<V> | null = null, drag: Drag | null = null, before = new Map<string, Box>(), loop = 0, last = 0, turnKey = '', turnAt = 0;
  const clear = (el: HTMLElement) => { el.style.translate = ''; el.classList.remove('lent', 'landing', 'touched', 'now', 'goal', 'over'); };

  // ---------- 떠 있는 카드 ----------
  function lift(from: HTMLElement, b: Box): Ghost {
    const el = document.createElement('div'); el.className = `${from.className.replace(/\b(up|dim|lent|landing|touched|now|picked)\b/g, '')} ghost`; el.innerHTML = from.innerHTML; el.style.setProperty('--w', `${b.w}px`); layerOf()?.append(el); return { el, x: b.x, y: b.y, tilt: 0 };
  }
  function glide(g: Ghost, x: number, y: number, dt: number, tau: number, big: number) {
    const k = calm() ? 1 : 1 - Math.exp(-dt / tau), vx = (x - g.x) * k; g.x += vx; g.y += (y - g.y) * k; g.tilt += (clamp(vx * 1.6, F.tilt) - g.tilt) * Math.min(1, dt / 90); g.el.style.transform = `translate(${g.x}px,${g.y}px) translate(-50%,-50%) rotate(${calm() ? 0 : g.tilt.toFixed(1)}deg) scale(${big})`;
  }
  const near = (g: Ghost, x: number, y: number) => Math.hypot(g.x - x, g.y - y) < 2;
  const drop = (g: Ghost | null | undefined) => g?.el.remove();
  function letGo(home = true) { if (!drag) return; signs.show(null); if (home && drag.ghost) { drag.mode = 'home'; drag.id = -1; } else { drop(drag.ghost); drag = null; } }

  // ---------- 매 순간 ----------
  const mark = (want: Map<HTMLElement, { shift?: Shift; cls: string[] }>, el: HTMLElement | null, cls: string[], shift?: Shift) => { if (!el) return; const w = want.get(el) ?? { cls: [] }; w.cls.push(...cls); if (shift) w.shift = { x: (w.shift?.x ?? 0) + shift.x, y: (w.shift?.y ?? 0) + shift.y }; want.set(el, w); };
  function paint(dt: number) {
    const p = now, t = performance.now(); if (!p) return; const want: Parameters<typeof mark>[0] = new Map();
    if (drag) own(drag, dt, t, want); hands(p, dt, t, want);
    for (const spot of flights.hidden.keys()) mark(want, find(spot), ['landing']);
    for (const [el] of dressed) if (!want.has(el)) { clear(el); dressed.delete(el); }
    for (const [el, w] of want) { const s = w.shift, key = `${s ? `${s.x.toFixed(1)}px ${s.y.toFixed(1)}px` : ''}|${w.cls}`; if (dressed.get(el) === key) continue; clear(el); if (s) el.style.translate = key.split('|')[0]; if (w.cls.length) el.classList.add(...w.cls); dressed.set(el, key); }
  }
  function own(d: Drag, dt: number, t: number, want: Parameters<typeof mark>[0]) {
    const el = document.querySelector<HTMLElement>(`[data-grip="${d.name}"]`), { w } = d.home, dx = d.x - d.sx, dy = d.y - d.sy, sign = (h: boolean, a: number, x: number, y: number) => signs.show({ z: d.grip.z, i: d.grip.i, h, t: cut(a), x: cut(clamp(x, 4)), y: cut(clamp(y, 4)) } satisfies CardSign);
    if (d.mode === 'browse') { const y = Math.min(0, dy) * .8 - w * F.rise, x = clamp((d.x - d.home.x) * .25, w * .3); mark(want, el, ['touched', 'now'], { x, y }); return sign(false, 0, x / w, y / w + F.rise); }
    if (d.mode === 'tease') { const far = Math.hypot(dx, dy) || 1, k = w * F.leash * Math.tanh(far / (w * F.leash)) / far; mark(want, el, ['touched', 'now'], { x: dx * k, y: dy * k }); return sign(true, 0, dx * k / w, dy * k / w); }
    const g = d.ghost!; mark(want, el, ['lent']);
    if (d.mode === 'home') { glide(g, d.home.x, d.home.y, dt, F.home, 1); if (!el || near(g, d.home.x, d.home.y)) letGo(false); return; }
    const goal = find(d.grip.to!), o = boxOf(goal) ?? d.home;
    if (d.mode === 'wait') { glide(g, o.x, o.y, dt, F.home, 1); sign(true, 1, 0, 0); if (t > d.until) letGo(); return; }
    const x = d.x, y = d.y - (d.touch ? w * F.above : 0); glide(g, x, y, dt, F.follow, 1.08); mark(want, goal, over(d) ? ['goal', 'over'] : ['goal']);
    const gx = o.x - d.home.x, gy = o.y - d.home.y, len = gx * gx + gy * gy || 1, a = Math.max(0, Math.min(1, ((x - d.home.x) * gx + (y - d.home.y) * gy) / len)); sign(true, a, (x - d.home.x - gx * a) / w, (y - d.home.y - gy * a) / w);
  }
  const over = (d: Drag) => { const goal = find(d.grip.to!), pad = d.home.w * F.reach; return inside(goal, d.x, d.y, pad) || inside(goal, d.x, d.y - (d.touch ? d.home.w * F.above : 0), pad); };
  function hands(p: Shown<V>, dt: number, t: number, want: Parameters<typeof mark>[0]) {
    const { turn, round } = p.room, all = signs.all<CardSign>();
    if (turn && p.room.phase === 'playing' && !calm()) for (const m of rules.musing?.(p) ?? []) { const s = muse(m, round, turn.no, t - turnAt); if (s) all.push({ seat: m.seat, data: s }); }
    for (const o of others.values()) o.live = false;
    for (const { seat, data: s } of all) {
      const seen = rules.seen?.(p, seat, s), el = seen ? find(seen.at) : null, o = others.get(seat); if (!seen || !el) continue;
      if (o && o.at !== seen.at) { drop(o.ghost); others.delete(seat); }
      const b = o?.at === seen.at ? o.home : homeOf(el), w = b?.w ?? 0; if (!b) continue; if (seen.also) mark(want, find(seen.also), ['touched'], { x: s.x * w * .5, y: -w * (F.rise + s.t * .5) });
      if (!s.h || seen.to === null) { mark(want, el, ['touched'], { x: s.x * w, y: s.h ? s.y * w : s.y * w - w * F.rise }); continue; }
      const to = boxOf(find(seen.to)) ?? b, mine = others.get(seat) ?? { ghost: lift(el, b), home: b, at: seen.at, i: s.i, live: true }; others.set(seat, mine); mine.live = true; mark(want, el, ['lent']);
      glide(mine.ghost, b.x + (to.x - b.x) * s.t + s.x * w, b.y + (to.y - b.y) * s.t + s.y * w, dt, F.chase, 1.05);
    }
    for (const [seat, o] of others) if (!o.live) { const el = find(o.at); glide(o.ghost, o.home.x, o.home.y, dt, F.home, 1); if (!el || near(o.ghost, o.home.x, o.home.y)) { drop(o.ghost); others.delete(seat); } else mark(want, el, ['lent']); }
  }
  function frame(t: number) { loop = requestAnimationFrame(frame); const dt = Math.min(100, t - last || 16); last = t; paint(dt); }

  // ---------- 내 손가락 ----------
  const gripAt = (el: Element | null | undefined) => el?.closest<HTMLElement>('.game [data-grip]') ?? null;
  function down(e: PointerEvent) {
    const el = gripAt(e.target as Element), name = el?.dataset.grip; if (!el || !name || !now || e.button > 0) return; const grip = now.room.phase === 'playing' ? rules.grip?.(now, name) : null; if (!grip) return;
    e.preventDefault(); if (drag?.mode === 'home') letGo(false); if (drag) return; const home = homeOf(el); if (!home) return;
    // 판을 새로 그리면 카드가 바뀌어도 손가락은 놓치지 않게, 바뀌지 않는 바깥 칸이 받는다
    try { el.closest<HTMLElement>('.game')!.setPointerCapture(e.pointerId); } catch { /* 없는 브라우저 */ }
    drag = { id: e.pointerId, name, grip, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, at: performance.now(), touch: e.pointerType === 'touch', far: 0, mode: 'browse', home, ghost: null, until: 0 }; paint(16);
  }
  function move(e: PointerEvent) {
    const d = drag; if (!d || d.id !== e.pointerId || !now) return; d.x = e.clientX; d.y = e.clientY; const dx = d.x - d.sx, dy = d.y - d.sy; d.far = Math.max(d.far, Math.hypot(dx, dy));
    if (d.mode !== 'browse') return; const alone = !d.name.includes(':'), pulled = alone ? Math.hypot(dx, dy) > d.home.w * .3 : Math.abs(dy) > d.home.w * F.grab;
    if (pulled) { const el = document.querySelector<HTMLElement>(`[data-grip="${d.name}"]`); if (!el) return letGo(); if (d.grip.to === null) d.mode = 'tease'; else { d.mode = 'held'; d.ghost = lift(el, d.home); } navigator.vibrate?.(8); return; }
    // 옆으로 미끄러지면 옆 카드로 옮겨 간다
    const next = alone ? null : document.elementsFromPoint?.(d.x, d.y).map(gripAt).find(x => x), name = next?.dataset.grip; if (!next || !name || name === d.name || name.split(':')[0] !== d.name.split(':')[0]) return; const grip = rules.grip!(now, name); if (!grip) return;
    const home = homeOf(next); if (home) { d.name = name; d.grip = grip; d.home = home; navigator.vibrate?.(4); }
  }
  function up(e: PointerEvent) {
    const d = drag; if (!d || d.id !== e.pointerId) return; d.x = e.clientX; d.y = e.clientY;
    if (d.mode === 'browse') { const tapped = d.far < 10 && performance.now() - d.at < F.tapMs; letGo(false); if (tapped) rules.tap?.(d.name); }
    else if (d.mode === 'tease') { const dy = d.y - d.sy; letGo(false); if (Math.abs(dy) > d.home.w * F.grab) rules.tease?.(d.name, dy < 0); }
    else if (d.mode === 'held') { if (!over(d)) return letGo(); d.mode = 'wait'; d.id = -1; d.until = performance.now() + F.waitMs; if (rules.drop?.(d.name) === 'hold') d.until = Infinity; }
  }
  const cancel = (e: PointerEvent) => { if (drag?.id === e.pointerId) letGo(); }, away = () => { if (document.hidden && drag && drag.mode !== 'wait') letGo(false); };
  // 톡 누르는 것으로는 내지지 않는다. 자판과 화면 읽기 기능의 누름(detail 0)만 버튼으로 듣는다
  const click = (e: MouseEvent) => { if (e.detail > 0 && gripAt(e.target as Element)) e.stopPropagation(); };
  const still = (e: Event) => { if (gripAt(e.target as Element) || drag) e.preventDefault(); };
  const on: [string, (e: any) => void, boolean?][] = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', cancel], ['visibilitychange', away], ['click', click, true], ['contextmenu', still], ['selectstart', still], ['dragstart', still]];
  for (const [k, f, c] of on) document.addEventListener(k, f, c); loop = requestAnimationFrame(frame);

  /** 들고 있던 카드가 있으면 거기에서, 없으면 새로 그리기 전의 자리에서 떠난다 */
  function origin(m: Move): Box | null {
    if (m.by !== undefined && m.by === now!.room.me && drag?.ghost && drag.grip.z === m.from.split(':')[0] && (m.held === undefined || m.held === drag.grip.i)) { const { x, y } = drag.ghost, w = drag.home.w; drop(drag.ghost); drag = null; signs.show(null); return { x, y, w }; }
    const o = m.by === undefined ? undefined : others.get(m.by); if (o && (m.held === undefined || m.held === o.i)) { others.delete(m.by!); drop(o.ghost); return { x: o.ghost.x, y: o.ghost.y, w: o.home.w }; }
    return before.get(m.from) ?? boxOf(find(m.from));
  }
  /** 새로 그린 뒤에도 만지던 카드가 그대로 있으면 이어서 만진다 */
  function keep(p: Shown<V>) {
    if (!drag) return; const el = document.querySelector<HTMLElement>(`[data-grip="${drag.name}"]`), grip = p.room.phase === 'playing' && el ? rules.grip?.(p, drag.name) ?? null : null, home = homeOf(el); if (home) drag.home = home;
    if (!grip && drag.mode !== 'home') letGo(!!el); else if (grip) { if (drag.mode === 'tease' && grip.to !== null) drag.mode = 'browse'; if (grip.to === null && drag.ghost && drag.mode !== 'home') letGo(); else drag.grip = grip; }
  }
  return {
    back() { if (drag?.mode === 'wait') letGo(); }, sent() { if (drag?.mode === 'wait') drag.until = performance.now() + F.waitMs; },
    wrap: play => ({
      ...play,
      draw(p) { before = survey(); const key = `${p.room.game.id}.${p.room.round}.${p.room.turn?.no}`; if (key !== turnKey) { turnKey = key; turnAt = performance.now(); } now = p; return play.draw(p); },
      drawn(p) { play.drawn?.(p); for (const el of dressed.keys()) if (!el.isConnected) dressed.delete(el); for (const o of others.values()) { const b = homeOf(find(o.at)); if (b) o.home = b; } if (drag?.mode !== 'wait') keep(p); paint(0); },
      news(p) {
        const b = p.before, same = b?.room.round === p.room.round && b.room.game.id === p.room.game.id, fresh = !same && p.room.phase === 'playing' && (b ? true : p.room.turn!.no <= 1), events = (same ? p.room.log.slice(b.room.log.length) : fresh ? p.room.log : []) as E[];
        if (!same) flights.stop(); let ms = 0;
        if (events.length && events.length < 60) { for (const x of rules.mixed?.(p, events) ?? []) flights.mix(x); ms = flights.play(rules.moves(p, events, fresh), origin, layerOf(), () => paint(0)); if (fresh || (b && b.room.turn?.no !== p.room.turn?.no) || p.room.phase !== 'playing') { if (drag?.mode === 'wait') letGo(); } }
        if (drag) keep(p); paint(0); return Math.max(ms, play.news?.(p) ?? 0);
      },
      close() { cancelAnimationFrame(loop); for (const [k, f, c] of on) document.removeEventListener(k, f, c); flights.stop(); for (const o of others.values()) drop(o.ghost); others.clear(); drop(drag?.ghost); drag = null; now = null; layerOf()?.replaceChildren(); play.close?.(); },
    }),
  };
}
