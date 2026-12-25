// 꼬리잡기 화면. 구역은 방의 소식으로, 판은 실시간 장면으로 그린다.
import { alone, commonBar, esc, LEVEL, num, svgIcon, wait, type Field, type GameScreen, type Playing, type Shown, type Tools } from '../../../../core/screen/index.ts';
import { ahead } from '../way.ts';
import { FLIP, ICE, INK, type Dir, type Frame, type Happened, type Mode, type Results, type Settings, type TailsView } from '../contracts.ts';
import { policy } from '../policy.ts';
import { cellsOf, COLORS, paint, TRICK, type Boom } from './board.ts';
import { sound } from './sounds.ts';

type P = Shown<TailsView>;
const SWIPE = 16;                                             // 손가락이 이만큼(px) 옆으로 움직이면 꺾는다
const KEYS: Record<string, -1 | 1> = { ArrowLeft: -1, ArrowRight: 1, KeyA: -1, KeyD: 1 };
const nameOf = (p: P, seat: number) => esc(p.room.seats[seat]?.name ?? '');
const playing = (p: P) => p.room.phase === 'playing' && p.room.me !== null && p.room.dealt.includes(p.room.me);
const hasTrick = (s: Settings) => s.ink || s.ice || s.flip;
const setOf = (p: P) => p.room.settings as Settings;

function over(p: P): string {
  const { room, view: v, host, solo } = p;
  if (room.phase === 'result' && v.scores) return `<div class="ranks"><ol>${v.scores.map(s => `<li class="${s.seat === room.me ? 'mine' : ''}"><i style="background:${COLORS[s.seat]}"></i><span>${s.place}등</span><b>${nameOf(p, s.seat)}</b><em>${setOf(p).mode === 'score' ? `${num(s.score)}점` : s.alive ? '끝까지 남음' : `${s.lasted}초 버팀`}${s.catches ? `, ${s.catches}번 잡음` : ''}</em></li>`).join('')}</ol></div>`;
  return room.phase === 'idle' ? `<div class="ranks"><p>${alone(p) ? `같이 할 사람이 없어요${host ? '' : '. 방장이 새 사람을 받으면 이어져요'}` : solo ? '곧 시작해요' : '사람을 기다리고 있어요'}</p></div>` : '';
}
/** 판 위의 아이템과 같은 그림 */
const ART: Record<number, string> = {
  [INK]: '<circle cx="12" cy="12" r="10" fill="#0b0710" stroke="#fff" stroke-width="1.8"/><circle cx="9.7" cy="10.8" r="2.5" fill="#fff"/><circle cx="15" cy="14" r="1.5" fill="#fff"/>',
  [ICE]: '<circle cx="12" cy="12" r="10" fill="#d6f3ff" stroke="#4fb8ff" stroke-width="1.8"/><path d="M6 12h12M9 6.8l6 10.4M15 6.8L9 17.2" stroke="#1d7fc4" stroke-width="1.8" fill="none"/>',
  [FLIP]: '<circle cx="12" cy="12" r="10" fill="#8a4bff" stroke="#fff" stroke-width="1.8"/><path d="M7 9h10l-3-2.4M17 15H7l3 2.4" stroke="#fff" stroke-width="1.8" fill="none"/>',
};
const art = (kind: number) => `<svg class="trick" viewBox="0 0 24 24" aria-hidden="true">${ART[kind]}</svg>`;
const useButton = '<button class="use" data-use id="tails-use" disabled><small>아이템</small></button>';
const bend = (way: -1 | 1) => `<button data-turn="${way}" aria-label="${way < 0 ? '왼쪽' : '오른쪽'}으로 꺾기">${svgIcon(way < 0 ? '<path d="M19 19v-5a5 5 0 0 0-5-5H4M9 4L4 9l5 5"/>' : '<path d="M5 19v-5a5 5 0 0 1 5-5h10M15 4l5 5-5 5"/>')}</button>`;
/** 가던 방향에서 왼쪽과 오른쪽으로 꺾는 버튼. 양손 엄지에 하나씩, 아이템은 그 사이 */
const keys = (item: boolean) => `<div class="keys ${item ? 'three' : ''}">${bend(-1)}${item ? useButton : ''}${bend(1)}</div>`;
const still = (html: string) => `<div class="keys-room">${html}</div>`;   // 버튼이 없을 때도 높이를 지켜서 판의 크기가 바뀌지 않게
function bar(p: P, out: boolean): string {
  const common = commonBar(p); return common !== null ? still(common) : !playing(p) ? still(wait('다음 판부터 같이 해요')) : out ? still(wait('탈락했어요. 끝날 때까지 구경해요')) : keys(hasTrick(setOf(p)));
}
/** 위쪽 순위 줄. 앞선 순서 */
function scores(p: P, f: Frame) {
  const { mode } = setOf(p); return [...f.snakes].sort(ahead(mode)).map(s => `<span class="${s.seat === p.room.me ? 'mine' : ''} ${s.alive ? '' : 'dead'}"><i style="background:${COLORS[s.seat]}"></i>${nameOf(p, s.seat)} <b>${mode === 'score' ? s.score : s.out === null ? s.len : '탈락'}</b></span>`).join('');
}

function open({ live, toast, redraw }: Tools): Playing<TailsView> {
  let now: P | null = null, loop = 0, heard = 0, aim: { dir: Dir; until: number } | null = null, booms: Boom[] = [], last: Frame | null = null, said = 0, out = false; const calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false; const put = (id: string, html: string) => { const el = document.getElementById(id); if (el && el.innerHTML !== html && el.dataset.now !== html) { el.innerHTML = html; el.dataset.now = html; } };
  const can = () => !!now && playing(now) && !document.querySelector('.sheet');

  const turn = (way: -1 | 1) => { if (!can()) return; const mine = last?.snakes.find(s => s.seat === now!.room.me), s = live.now<Frame>(); if (mine && s) aim = { dir: (mine.dir + (s.tick < mine.flip ? -way : way) + 4) % 4 as Dir, until: performance.now() + 300 }; live.press({ turn: way }); };
  const use = () => { if (can() && last?.snakes.find(s => s.seat === now!.room.me)?.held) { live.press({ use: true }); (document.getElementById('tails-use') as HTMLButtonElement | null)!.disabled = true; } };

  function show(e: Happened, p: P, f: Frame) {
    const me = p.room.me, score = setOf(p).mode === 'score', name = (s: number) => s === me ? '나' : `${nameOf(p, s)} 님`, say = (t: string) => { put('tails-news', t); said = performance.now(); };
    if (e.type === 'eat') { if (e.seat === me) sound('eat'); }
    else if (e.type === 'pop') {
      booms.push({ cells: last ? cellsOf(last, last.snakes.find(s => s.seat === e.seat)!) : [], seat: e.seat, at: e.at }); booms = booms.slice(-8); sound('pop');
      if (e.seat === me) { say(e.by === null ? '터졌어요' : `${name(e.by)}에게 막혀서 터졌어요`); navigator.vibrate?.(90); } else if (e.by === me) say(`${name(e.seat)}을 잡았어요!${score ? ` +${policy.points.catch}점` : ''}`);
    } else if (e.type === 'bite') { if (e.seat === me) { say(`꼬리를 뺏었어요 +${e.n}${score ? '점' : ''}`); sound('bite'); } else if (e.from === me) { say(`${name(e.seat)}이 내 꼬리를 물었어요 -${e.n}`); sound('ouch'); navigator.vibrate?.(40); } }
    else if (e.type === 'got') { if (e.seat === me) { say(e.kept ? `${TRICK[e.what]} 획득` : '이미 하나 갖고 있어요'); if (e.kept) sound('got'); } }
    else { say(`${e.seat === me ? '내가' : `${name(e.seat)}이`} ${TRICK[e.what]}!`); sound('trick'); }
  }
  function frame() {
    loop = requestAnimationFrame(frame); const p = now, scene = p && live.now<Frame>(), canvas = document.getElementById('tails') as HTMLCanvasElement | null; if (!p || !scene || !canvas) return;
    const f = scene.data, me = p.room.me, going = p.room.phase === 'playing';
    const lost = f.snakes.some(s => s.seat === me && s.out !== null); if (lost !== out) { out = lost; redraw(); }
    const held = f.snakes.find(s => s.seat === me)?.held ?? null, button = document.getElementById('tails-use') as HTMLButtonElement | null; if (button) { put('tails-use', held ? `${art(held)}<small>${TRICK[held]}</small>` : '<small>아이템</small>'); button.disabled = !held; }
    // 장면이 여러 번 왔어도 소식은 한 번씩만, 보여 줄 때가 되면 알린다
    for (const e of f.events) if (e.id > heard && e.at <= scene.tick) { heard = e.id; if (scene.tick - e.at < 60) show(e, p, f); } last = f;
    const c = canvas.getContext?.('2d'), box = canvas.parentElement!, ratio = Math.min(3, devicePixelRatio || 1), width = Math.floor(Math.min(box.clientWidth, box.clientHeight * f.w / f.h));
    if (c && width > 0) {
      const w = Math.round(width * ratio), h = Math.round(w * f.h / f.w); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; canvas.style.width = `${width}px`; canvas.style.height = `${width * f.h / f.w}px`; }
      const mine = f.snakes.find(s => s.seat === me); if (aim && (performance.now() > aim.until || mine?.dir === aim.dir)) aim = null;
      paint(c, w, { frame: f, tick: scene.tick, me, aim: aim?.dir ?? null, bite: setOf(p).bite, names: p.room.seats.map((s, i) => i === me ? '나' : s?.name ?? ''), booms, still: calm });
    }
    put('tails-scores', scores(p, f)); const left = f.left === null ? null : Math.ceil(Math.max(0, f.left - (going && !scene.hold ? Math.max(0, scene.tick - f.t) : 0)) / policy.hz), alive = f.snakes.filter(s => s.alive).length;
    put('tails-left', left === null ? `${alive}명 남음` : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`); document.getElementById('tails-left')?.classList.toggle('soon', left === null ? alive < 3 : left <= 10); if (said && performance.now() - said > 1500) { put('tails-news', ''); said = 0; }
    put('tails-count', !going ? '' : scene.wait ? '<small>누가 돌아오기를 기다리고 있어요</small>' : scene.hold ? String(Math.min(3, Math.ceil(scene.hold / 1000))) : f.over ? '<small>끝!</small>' : '');
  }

  // ---------- 조작: 꺾기 버튼을 누르거나, 화면 어디서든 왼쪽이나 오른쪽으로 민다 ----------
  const fingers = new Map<number, { x: number; y: number; key: HTMLElement | null; did: -1 | 1 | 0 }>(), keyOf = (el: Element | null | undefined) => el?.closest<HTMLElement>('[data-turn]') ?? null;
  const hold = (key: HTMLElement | null, was: HTMLElement | null) => { was?.classList.remove('on'); key?.classList.add('on'); if (key) turn(+key.dataset.turn! as -1 | 1); };
  const down = (e: PointerEvent) => { const el = e.target as HTMLElement, key = keyOf(el); if (el.closest?.('[data-use]')) { e.preventDefault(); use(); } else if (key) { e.preventDefault(); hold(key, null); fingers.set(e.pointerId, { x: 0, y: 0, key, did: 0 }); } else if (el.closest?.('.g-tails') && !el.closest('button')) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, key: null, did: 0 }); };
  const move = (e: PointerEvent) => {
    const f = fingers.get(e.pointerId); if (!f) return; if (f.key) { const key = keyOf(document.elementFromPoint?.(e.clientX, e.clientY)); if (key && key !== f.key) { hold(key, f.key); f.key = key; } return; } // 누른 채로 옆 키로 미끄러져도 된다
    // 한 번 밀면 한 번만 꺾인다. 길게 밀어도 두 번 꺾이지 않고, 떼지 않고 반대로 밀면 반대로 꺾인다
    const x = e.clientX - f.x, way = x < 0 ? -1 : 1; if (way === f.did) { f.x = e.clientX; f.y = e.clientY; return; } if (Math.abs(x) < SWIPE || Math.abs(x) < Math.abs(e.clientY - f.y)) return; f.x = e.clientX; f.y = e.clientY; f.did = way; turn(way);
  };
  const up = (e: PointerEvent) => { fingers.get(e.pointerId)?.key?.classList.remove('on'); fingers.delete(e.pointerId); };
  const key = (e: KeyboardEvent) => { if (e.code === 'Space' && can()) { e.preventDefault(); if (!e.repeat) use(); return; } const d = KEYS[e.code]; if (d === undefined || e.target instanceof HTMLInputElement || !can()) return; e.preventDefault(); if (!e.repeat) turn(d); };
  const noMenu = (e: Event) => { if ((e.target as HTMLElement).closest?.('.g-tails')) e.preventDefault(); };   // 길게 눌러도 글자가 잡히거나 메뉴가 뜨지 않게
  const on: [string, (e: any) => void][] = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['keydown', key], ['contextmenu', noMenu], ['selectstart', noMenu]];
  for (const [t, h] of on) document.addEventListener(t, h); loop = requestAnimationFrame(frame);

  return {
    draw(p) { now = p; return { 'tails-over': over(p), bar: bar(p, out) }; },
    turned(p) { if (p.room.phase === 'playing' && now?.room.round !== p.room.round) { heard = 0; booms = []; last = null; out = false; } },
    news(p) {
      if (p.room.phase === 'result' && p.before?.room.phase === 'playing' && !document.hidden) sound(p.view.scores?.find(s => s.seat === p.room.me)?.place === 1 ? 'win' : 'end');
      if (p.room.phase === 'playing' && !p.m.seated && p.before === null) toast('이번 판은 구경하고, 다음 판부터 해요'); return 0;
    },
    on: {}, close() { cancelAnimationFrame(loop); for (const [t, h] of on) document.removeEventListener(t, h); },
  };
}

const onOff = (key: 'bite' | 'ink' | 'ice' | 'flip', label: string, sub: string): Field<Settings> => ({ key, label, choices: () => [['on', '있음', sub], ['off', '없음']], get: s => s[key] ? 'on' : 'off', set: (s, k) => ({ ...s, [key]: k === 'on' }), note: sub });
const fields: Field<Settings>[] = [
  { key: 'match', label: '겨루는 방법', ask: '어떻게 겨룰까요?', first: true, choices: () => [['death', '데스매치', '박으면 탈락. 끝까지 남으면 이겨요'], ['score', '점수 내기', '시간 안에 점수를 가장 많이 모으면 이겨요']], get: s => s.mode, set: (s, k) => ({ ...s, mode: k as Mode }) },
  { key: 'seconds', label: '시간', ask: '한 판을 얼마나 할까요?', when: s => s.mode === 'score', choices: () => [['60', '1분'], ['120', '2분'], ['180', '3분']], get: s => String(s.seconds), set: (s, k) => ({ ...s, seconds: +k }) },
  { key: 'speed', label: '빠르기', choices: () => [['slow', '느리게'], ['mid', '보통'], ['fast', '빠르게']], get: s => s.speed, set: (s, k) => ({ ...s, speed: k as Settings['speed'] }) },
  onOff('bite', '꼬리 뺏기', '남의 꼬리 끝 세 칸을 물면 내 꼬리가 돼요.'),
  onOff('ink', '먹물', '다른 사람 화면에 먹물이 튀어요.'), onOff('ice', '얼음', '다른 사람이 모두 느려져요.'), onOff('flip', '거꾸로', '다른 사람의 방향이 반대로 움직여요.'),
];
const help = (p: P) => {
  const s = setOf(p), tricks = ([['ink', '먹물', INK], ['ice', '얼음', ICE], ['flip', '거꾸로', FLIP]] as const).filter(([k]) => s[k]);
  return `<section class="stackv"><h3>꼬리잡기 하는 법</h3><ol class="steps">${['아래 두 버튼을 누르거나 화면을 왼쪽, 오른쪽으로 밀면, 가던 방향에서 그쪽으로 꺾여요.', '노란 먹이를 먹으면 꼬리가 길어져요.', ...s.mode === 'death' ? ['벽이나 몸에 박으면 탈락이에요. 끝까지 남은 사람이 이겨요.', '45초가 지나면 벽이 한 줄씩 좁혀 와요. 붉게 깜박이는 곳에서 나오세요.'] : ['벽이나 몸에 박으면 터지고, 처음 길이로 다시 나와요. 모은 점수는 그대로예요.', `먹이는 ${policy.points.food}점, 뺏은 꼬리는 한 칸에 ${policy.points.tail}점, 한 명 잡으면 ${policy.points.catch}점이에요.`]].map(t => `<li>${t}</li>`).join('')}</ol></section>
  <section class="stackv"><h3>방해하기</h3><dl><div><dt>길 막기</dt><dd>앞을 가로질러 내 몸에 박게 만들면 잡은 거예요. 머리끼리 부딪히면 짧은 쪽이 터져요.</dd></div>${s.bite ? '<div><dt>꼬리 뺏기</dt><dd>꼬리 끝 세 칸은 속이 비어 보여요. 거기를 물면 내 꼬리가 돼요.</dd></div>' : ''}
  ${tricks.length ? '<div><dt>아이템</dt><dd>하나까지 갖고 있다가 가운데 버튼으로 써요. 이미 있을 때 먹은 것은 사라지고, 터지면 갖고 있던 것도 없어져요.</dd></div>' : ''}
  ${tricks.map(([k, t, kind]) => `<div><dt>${art(kind)}${t}</dt><dd>${{ ink: '다른 사람 화면에 먹물이 튀어요.', ice: '다른 사람이 모두 느려져요.', flip: '다른 사람은 누른 쪽과 반대로 가요.' }[k]}</dd></div>`).join('')}</dl></section>`;
};

export const tailsScreen: GameScreen<Settings, TailsView> = {
  id: 'tails', v: 2, name: '꼬리잡기', title: () => '꼬리잡기', summary: s => s.mode === 'death' ? '데스매치' : '점수 내기', fields, open, help,
  frame: '<div class="tails"><div class="tails-top"><div id="tails-scores"></div><b id="tails-left"></b></div><div class="tails-field"><canvas id="tails" role="img" aria-label="꼬리잡기 판"></canvas><div id="tails-news" role="status"></div><div id="tails-count"></div><div id="tails-over"></div><div class="float"><div id="ask"></div></div></div></div><div class="bar" id="bar"></div>',
  record: v => `${num(v.record.rounds)}판 중 1등 <b>${num(v.record.wins)}번</b>${v.record.best ? `, 최고 ${num(v.record.best)}점` : ''}`,
  results: ({ rows }: Results) => `<ol>${rows.map(r => `<li><b>${esc(r.name)}</b><span class="net">1등 ${num(r.wins)}번</span><span class="hint">${r.level ? `AI ${LEVEL[r.level]}, ` : ''}${num(r.rounds)}판, ${num(r.catches)}번 잡음${r.best ? `, 최고 ${num(r.best)}점` : ''}</span></li>`).join('')}</ol>`,
};
