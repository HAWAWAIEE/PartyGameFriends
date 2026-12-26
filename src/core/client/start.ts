// 첫 화면. 한 화면에 하나씩만 묻고, 마지막에 한 번에 보여 준다. 그리기와 다음 단계 고르기만 하고, 접속은 shell이 한다.
import type { RoomDoor } from '../contracts/index.ts';
import { esc } from '../screen/index.ts';
import { farShelf, LEVELS, screenOf, screensIn, settingsOf, sizesOf, withField, withGame, type Setup, type Shelf } from './setup.ts';

/** 게임이 묻는 단계는 'ask:설정이름' */
export type Step = 'mode' | 'friends' | 'near' | 'far' | 'join' | 'server' | 'open' | 'game' | 'size' | 'levels' | 'name' | 'check' | `ask:${string}`;
export interface StartState extends Setup {
  step: Step; friends: boolean;
  near: boolean;                                      // 같은 와이파이 방을 고름
  canNear: boolean; app: boolean; nearSaved: boolean;               // 폰끼리 이을 수 있는 페이지인지, 내가 만들던 방이 있는지
  editing: boolean;                                   // 마지막 화면에서 한 줄만 고치러 온 중
  before: boolean;                                    // 지난번에 고른 설정이 있음
  solo: boolean;                                      // 하던 판이 있음
  server: { rooms: RoomDoor } | null;
  back: string | null;                                // 전에 들어갔던 방
  address: string; link: string; error: string; busy: boolean;
}
/** 앱마다 다른 것: 담긴 게임, 이름, 첫 화면의 그림 */
export interface Look { shelf: Shelf; app: string; art: string }
const fieldsOf = (l: Look, s: Setup) => screenOf(l.shelf, s.game)!.fields.filter(f => f.when?.(settingsOf(l.shelf, s)) ?? true);
/** 혼자 할 때는 이름을 묻지 않는다 */
const linesOf = (l: Look, s: StartState): Step[] => {
  const asked = fieldsOf(l, s).filter(f => f.ask), steps = (first: boolean) => asked.filter(f => !!f.first === first).map((f): Step => `ask:${f.key}`);
  return ['game', ...steps(true), 'size', ...steps(false), 'levels', ...(s.friends ? ['name' as const] : []), 'check'];
};

export const goTo = (s: StartState, step: Step): StartState => ({ ...s, step, error: '' });
export function next(l: Look, s: StartState): StartState { const all = linesOf(l, s); return { ...goTo(s, s.editing ? 'check' : all[all.indexOf(s.step) + 1]), editing: false }; }
export function previous(l: Look, s: StartState): StartState {
  const all = linesOf(l, s), i = all.indexOf(s.step); if (s.editing) return { ...goTo(s, 'check'), editing: false };
  if (i > 0) return goTo(s, all[i - 1]); if (i === 0) return goTo(s, !s.friends ? 'mode' : s.near ? 'near' : 'far');
  return goTo(s, s.step === 'open' ? (s.server ? 'join' : 'server') : s.step === 'join' || s.step === 'server' ? 'far' : s.step === 'friends' ? 'mode' : 'friends');
}
/** 한 줄을 고른 결과. 하나만 고르는 것은 고르자마자 다음으로 간다 */
export function choose(l: Look, s: StartState, what: string, k: string): StartState {
  switch (what) {
    case 'mode': return k === 'solo' ? goTo({ ...s, friends: false }, 'game') : goTo({ ...s, friends: true, near: false }, 'friends');
    case 'friends': return k === 'near' ? goTo({ ...s, near: true }, 'near') : goTo({ ...s, near: false }, 'far');
    case 'near': return goTo(s, 'game');
    case 'far': { const can = screensIn(farShelf(l.shelf)); return k === 'join' ? goTo(s, s.server ? 'join' : 'server') : goTo(can.some(g => g.id === s.game) ? s : withGame(l.shelf, s, can[0].id), 'game'); }
    case 'game': return next(l, withGame(l.shelf, s, k));
    case 'size': return next(l, { ...s, size: +k });
    case 'levels': { const levels = s.levels.includes(k) ? s.levels.filter(x => x !== k) : [...s.levels, k]; return levels.length ? { ...s, levels } : s; }
    case 'edit': return { ...goTo(s, k as Step), editing: true };
    default: return next(l, withField(l.shelf, s, what, k));
  }
}
/** 붙여 넣은 글에서 초대 링크를 찾는다. 다른 모양이면 null */
export function inviteIn(text: string): URL | null {
  const u = urlIn(text); return u && /^\/r\/[0-9a-f]{32}$/.test(u.pathname) && /^#[A-Za-z0-9_-]{1,64}\.[0-9a-f]{16,128}$/.test(u.hash) ? u : null;
}
/** 웹 주소만 받는다. javascript: 같은 주소는 거른다 */
export function urlIn(text: string): URL | null {
  const t = text.trim().split(/\s+/).find(x => /^https?:\/\//i.test(x)) ?? (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(text.trim()) ? 'https://' + text.trim() : ''); if (!t) return null;
  try { const u = new URL(t); return !u.username && (u.protocol === 'https:' || (u.protocol === 'http:' && u.hostname === 'localhost')) ? u : null; } catch { return null; }
}

// ---------- 그리기 ----------
export const message = (art: string, title: string, text: string, button: [string, string] | null) => `<div class="home">${art}<h1>${title}</h1><p>${text}</p>${button ? `<button class="go" data-do="${button[0]}">${button[1]}</button>` : ''}</div>`;

const tile = (what: string, k: string, title: string, sub = '', on: boolean | null = null, off = false) =>
  `<button class="tile" data-do="choose" data-what="${what}" data-k="${k}"${on === null ? '' : ` aria-pressed="${on}"`}${off ? ' disabled' : ''}><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}</button>`;
const tiles = (html: string[], cls = '') => `<div class="tiles ${cls}">${html.join('')}</div>`;
const bad = (s: StartState) => s.error ? `<p class="bad" role="alert">${s.error}</p>` : '';
const form = (id: string, s: StartState, input: string, button: string) => `<form class="stackv" data-form="${id}">${input}${bad(s)}<button class="go">${button}</button></form>`;
const levelNames = (s: StartState) => LEVELS.filter(([k]) => s.levels.includes(k)).map(([, t]) => t).join(', ');
const MAKE = '방 만들기', JOIN = '방에 입장하기';

type Page = [title: string, hint: string, body: string];
const ASK: Record<Exclude<Step, 'mode' | `ask:${string}`>, (s: StartState, l: Look) => Page> = {
  friends: () => ['멀티플레이', '', tiles([tile('friends', 'far', '멀리 있는 친구들과 플레이'), tile('friends', 'near', '가까이 있는 친구들과 플레이')])],
  near: s => ['가까이 있는 친구들과 플레이', s.canNear ? '모두 같은 와이파이에 연결해 주세요.' : '여기서는 안 돼요. 게임 파일을 폰에 받아 크롬으로 열어 주세요.', (s.canNear && s.nearSaved ? '<button class="go" data-do="near-resume">하던 방 이어서 열기</button>' : '')
    + tiles([tile('near', 'make', MAKE, '', null, !s.canNear)].concat(s.app ? [] : [tile('near', 'join', JOIN, '', null, !s.canNear)]))],
  far: s => ['멀리 있는 친구들과 플레이', '', tiles([
    tile('far', 'make', MAKE, !s.server ? '아직 준비 중이에요' : s.server.rooms === 'closed' ? '방장 암호를 먼저 정해야 해요' : '', null, !s.server || s.server.rooms === 'closed'), tile('far', 'join', JOIN)])
    + (s.back ? '<button class="quiet" data-do="rejoin">아까 그 방으로 돌아가기</button>' : '')],
  join: s => [JOIN, '', form('join', s, `<input type="text" id="invite" inputmode="url" autocomplete="off" aria-label="초대 링크" placeholder="초대 링크 붙여 넣기" value="${esc(s.link)}">`, '입장하기')],
  server: s => [JOIN, '', form('server', s, `<input type="text" id="address" inputmode="url" autocomplete="off" aria-label="초대 링크" placeholder="초대 링크 붙여 넣기" value="${esc(s.address)}">`, '입장하기')],
  open: s => ['새 창에서 열려요', '', `<a class="button go" href="${esc(s.link)}" target="_blank" rel="noopener noreferrer">${s.link.includes('#') ? '초대받은 방 열기' : '내 게임 열기'}</a><div class="link">${esc(s.link.split('#')[0])}</div>`],
  game: (s, l) => ['무슨 게임을 할까요?', '', (s.friends && !s.near ? farShelf(l.shelf) : l.shelf).groups.map(g => `<section class="group"><h3>${g.name}</h3>${tiles(g.games.map(x => tile('game', x.id, x.name, '', s.game === x.id)), 'three')}</section>`).join('')],
  size: (s, l) => ['나까지 몇 명이 할까요?', s.friends ? '빈자리는 AI가 앉아요.' : '', tiles(sizesOf(l.shelf, s.game).map(n => tile('size', String(n), `${n}명`, '', s.size === n)), 'many')],
  levels: s => ['AI는 얼마나 잘할까요?', '여러 개 고를 수 있어요.', tiles(LEVELS.map(([k, t]) => tile('levels', k, t, '', s.levels.includes(k)))) + `<button class="go" data-do="onward">${s.editing ? '이대로 하기' : '다음'}</button>`],
  name: s => ['내 이름은요?', '', form('name', s, `<input type="text" id="name" maxlength="12" autocomplete="nickname" aria-label="내 이름" placeholder="테이블에서 쓸 이름" value="${esc(s.name)}">`, s.editing ? '이대로 하기' : '다음')],
  check: (s, l) => {
    const line = (k: Step, t: string, v: string) => `<button class="line" data-do="choose" data-what="edit" data-k="${k}"><span>${t}</span><b>${v}</b><i aria-hidden="true">바꾸기</i></button>`, set = settingsOf(l.shelf, s);
    const rows = (first: boolean) => fieldsOf(l, s).filter(f => !!f.first === first).map(f => line(`ask:${f.key}`, f.label, f.choices(set).find(([k]) => k === f.get(set))?.[1] ?? '')).join('');
    return [s.friends ? '이대로 방을 만들까요?' : '이대로 시작할까요?', '', `<div class="lines">${line('game', '게임', screenOf(l.shelf, s.game)!.name)}${rows(true)}${line('size', '인원', s.size === 1 ? '나 혼자' : s.friends ? `모두 ${s.size}명` : `나와 AI ${s.size - 1}명`)}${rows(false)}${s.size === 1 ? '' : line('levels', 'AI 실력', levelNames(s))}${s.friends ? line('name', '내 이름', esc(s.name) || '정해 주세요') : ''}</div>
      ${s.friends && !s.near && s.server?.rooms === 'key' ? '<label class="field"><span>방장 암호</span><input type="password" id="roomkey" autocomplete="current-password"></label>' : ''}${bad(s)}
      <button class="go" data-do="${!s.friends ? 'solo' : s.near ? 'near-make' : 'create'}"${s.busy ? ' disabled' : ''}>${s.friends ? '방 만들기' : '시작하기'}</button>`];
  },
};
/** 게임이 설정에 적어 둔 것만 보고 그린다 */
function askField(l: Look, s: StartState, key: string): Page {
  const f = fieldsOf(l, s).find(x => x.key === key)!, set = settingsOf(l.shelf, s), all = f.choices(set);
  return [f.ask ?? f.label, '', tiles(all.map(([k, t, sub]) => tile(key, k, t, sub, f.get(set) === k)), all.length > 3 ? 'two' : '')];
}
export function start(l: Look, s: StartState): string {
  if (s.step === 'mode') return `<div class="home">${l.art}<h1>${l.app}</h1>${s.solo ? '<button class="go" data-do="resume">하던 게임 이어 하기</button>' : ''}
    ${tiles([tile('mode', 'solo', '싱글 플레이'), tile('mode', 'friends', '멀티플레이')])}<button class="about" data-do="about">오픈소스 정보</button></div>`;
  const [title, hint, body] = s.step.startsWith('ask:') ? askField(l, s, s.step.slice(4)) : ASK[s.step as keyof typeof ASK](s, l), all = linesOf(l, s), at = all.indexOf(s.step);
  return `<div class="home ask-one"><header><button class="quiet small" data-do="previous">뒤로</button>${at >= 0 && !s.editing ? `<div class="steps" role="img" aria-label="${all.length}단계 중 ${at + 1}번째">${all.map((_, i) => `<i${i <= at ? ' class="on"' : ''}></i>`).join('')}</div>` : ''}</header>
    <h2 tabindex="-1" id="question">${title}</h2>${hint ? `<p>${hint}</p>` : ''}${body}
    ${at === 0 && s.before && !s.editing ? '<button class="quiet" data-do="same">지난번 설정 그대로</button>' : ''}</div>`;
}
