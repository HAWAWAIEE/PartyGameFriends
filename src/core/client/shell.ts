// 앱의 껍데기: 첫 화면, 접속, 메뉴, 초대. 테이블은 고른 게임의 화면(GameScreen)에 맡긴다.
import type { ClientCommand, HostAction, Level, ServerMessage } from '../contracts/index.ts';
import { policy } from '../policy/index.ts';
import { ring, setSound, svgIcon, useShelf, store, wake, type GameScreen, type Playing, type Shown } from '../screen/index.ts';
import { createRoom, forgetNear, joinNear, knowsNear, nearSaved, openNear, openRoom, openSolo, serverInfo, soloSaved, type Channel, type Link, type NearRoom } from './channel.ts';
import { answerPage, answerUrl, callInFile, callSheet, callUrl, codeIn, doorSheet, doorUrl, ticketIn, lostSheet, nameApp, nearPossible, qr, scan, readPhoto, scanPage, sendGame, sendText } from './near.ts';
import { LiveLink } from './live.ts';
import { SignLink } from './signs.ts';
import { logicOf, roomOf, screenOf, tidy, type Setup, type Shelf } from './setup.ts';
import { about, ending, menu, type MenuState } from './sheets.ts';
import { choose, goTo, inviteIn, message as plain, next, previous, start, urlIn, type Look, type StartState } from './start.ts';
import { esc } from '../screen/index.ts';

export type { Shelf } from './setup.ts';
export interface App { name: string; source: string; web: string; license: string; storage: string; shelf: Shelf; art: string }
type Screen = Extract<ServerMessage, { type: 'view' }>;
const ICON = { help: svgIcon('<path d="M8.4 8.6a3.7 3.7 0 1 1 5.4 3.3c-1.2.7-1.8 1.4-1.8 2.7"/><path d="M12 18.6v.1" stroke-width="3"/>'), menu: svgIcon('<path d="M4 6.5h16M4 12h16M4 17.5h16"/>') };

export function runApp(o: App) {
useShelf(o.storage); nameApp(o.name, o.web);
const app = document.getElementById('app')!, live = document.getElementById('live')!, { shelf } = o, look: Look = { shelf, app: o.name, art: o.art }, message = (title: string, text: string, button: [string, string] | null) => plain(o.art, title, text, button);
const prefs = store.json<Partial<Setup>>('prefs');
let first: StartState = { step: 'mode', friends: false, near: false, canNear: nearPossible(), nearSaved: false, editing: false, before: prefs !== null, solo: false, server: null, back: null, address: store.get('server') ?? '', link: '', error: '', busy: false, ...tidy(shelf, prefs) };
const menuState: MenuState = { links: {}, mine: '', opened: null, canShare: typeof navigator.share === 'function', confirm: null };
let channel: Channel | null = null, screen: Screen | null = null, before: Shown<unknown>['before'] = null, clockOffset = 0, solo = false, online = true, sheet: 'menu' | 'help' | 'near' | 'door' | 'lost' | null = null, near: NearRoom | null = null, guesting: { code: string; copy: string } | null = null, camera: (() => void) | null = null, roomId = '', turnKey = '', invited: { link: Link; roomId: string } | null = null;
/** 지금 테이블을 그리는 게임 */
let stage: { game: GameScreen; play: Playing<unknown> } | null = null;
function leaveStage() { stage?.play.close?.(); stage = null; feed.stop(); signs.turn(null); }
/** 실시간 게임의 장면과 누른 것이 오가는 곳 */
const feed = new LiveLink(m => channel?.send(m));
const signs = new SignLink(m => channel?.send(m));
const looking = () => feed.off(document.hidden || sheet !== null);
document.addEventListener('visibilitychange', looking);

// ---------- 그리기: 바뀐 구역만 새로 쓴다 ----------
const drawn = new Map<string, string>();
function put(id: string, html: string) { if (drawn.get(id) === html) return; const el = document.getElementById(id); if (el) { el.innerHTML = html; drawn.set(id, html); } }
function page(html: string) { drawn.clear(); leaveStage(); app.innerHTML = html; }
function showStart(s: StartState) { const moved = s.step !== first.step; first = s; page(start(look, s)); if (moved) { document.getElementById('question')?.focus(); document.documentElement.scrollTop = 0; } }
/** 전에 들어갔던 방. 방 서버가 있는 페이지에서만 돌아갈 수 있다 */
const lastRoom = () => { const id = store.get('lastRoom'); return id && first.server && store.get(`room.${id}`) ? id : null; };
function showHome() { if (ticketIn(location.hash)) history.replaceState(null, '', location.pathname); channel?.stop(); channel = near = guesting = null; noCamera(); screen = before = null; sheet = null; showStart({ ...goTo(first, 'mode'), editing: false, busy: false, solo: soloSaved(), nearSaved: nearSaved(), back: lastRoom() }); }

const shown = (x: Screen): Shown<unknown> => ({ room: x.room, view: x.view, m: x.member, host: x.host, solo, online, before, clockOffset });
function topBar(p: Shown<unknown>, g: GameScreen): string {
  const alert = p.host?.invites.some(i => i.waitingDevice) ?? false, more = g.summary?.(p.room.settings);
  return `<strong>${g.title(p.room.settings)}</strong><span>${online ? `${p.room.round.toLocaleString('ko-KR')}번째 판${more ? ` · ${more}` : ''}` : '다시 연결하는 중'}</span>
    <button class="quiet round" data-do="help" aria-label="도움말">${ICON.help}</button><button class="quiet round ${alert ? 'dot' : ''}" data-do="menu" aria-label="메뉴${alert ? ', 확인할 것이 있어요' : ''}">${ICON.menu}</button>`;
}
/** 새 사람의 참가 요청. 하던 것을 막지 않게 위에 띄운다 */
function askBox({ host }: Shown<unknown>): string {
  const k = host?.asking[0]; if (!k) return '';
  return `<div class="ask" role="alertdialog" aria-label="참가 요청"><p><b>${esc(k.name)}</b> 님이 게임에 참가하고자 합니다${host!.asking.length > 1 ? `<small>${host!.asking.length - 1}명이 더 기다려요</small>` : ''}</p>
    <button class="quiet small" data-do="answer" data-k="no">거절</button><button class="go small" data-do="answer" data-k="yes">허용</button></div>`;
}
function draw() {
  if (!screen) return;
  const p = shown(screen), g = screenOf(shelf, p.room.game.id);
  if (p.room.phase === 'ended' && screen.results) { page(ending(shelf, screen.results, p.host !== null, solo)); return; }
  if (!g || g.v !== p.room.game.v) { page(message('게임 파일이 달라요', '방장이 가진 게임 파일을 다시 받아서 열어 주세요.', ['gohome', '첫 화면으로'])); return; }
  if (stage?.game !== g) { page(`<div class="game g-${g.id}"><header class="top" id="top"></header>${g.frame}</div><div id="over"></div>`); stage = { game: g, play: g.open(tools) }; }
  signs.turn(p.room.phase === 'playing' && logicOf(shelf, g.id).sign ? { round: p.room.round, turn: p.room.turn!.no } : null);
  const html = stage!.play.draw(p); put('top', topBar(p, g)); for (const [id, x] of Object.entries(html)) put(id, x); put('ask', askBox(p)); stage!.play.drawn?.(p);
  drawMenu(); runClocks();
  if (p.room.phase === 'playing' && p.room.turn!.live) feed.start(logicOf(shelf, g.id).live!.hz); else feed.stop(); looking();
}
const tools = { act: (action: object) => { const { round, turn } = screen!.room; if (turn) send({ type: 'act', round, turn: turn.no, action }); }, command: (command: object) => send({ type: 'game', command }), redraw: () => draw(), toast: (t: string) => toast(t), live: feed, signs };
/** 참가 요청이 오면 띠링. 한 사람에 한 번만, 게임의 연출이 끝난 뒤에 */
const knocked = new Set<string>(); let knocking: ReturnType<typeof setTimeout> | undefined;
function announce(p: Shown<unknown>, ms: number) {
  const list = p.host?.asking.map(k => `${k.seat}.${k.name}`) ?? []; clearTimeout(knocking); if (list.every(k => knocked.has(k))) return;
  const box = document.querySelector<HTMLElement>('.game'); box?.style.setProperty('--ask', `${ms}ms`); knocking = setTimeout(() => { list.forEach(k => knocked.add(k)); ring('knock'); box?.style.setProperty('--ask', '0ms'); }, ms);
}
const helpSheet = (p: Shown<unknown>) => `<div class="shade" data-do="close"><div class="sheet help" role="dialog" aria-modal="true" aria-label="도움말"><header><h2>도움말</h2>${p.room.phase === 'playing' && p.room.me !== null && !p.room.turn!.live && p.room.turn!.seats.includes(p.room.me) ? '<span class="yours">내 차례예요</span>' : ''}<button class="quiet small" data-do="close">닫기</button></header>${stage!.game.help(p)}</div></div>`;
function drawMenu() {
  const typed = (document.getElementById('guest') as HTMLInputElement | null)?.value ?? '', focused = document.activeElement?.id === 'guest', top = document.querySelector('.sheet')?.scrollTop ?? 0;
  const html = !screen || !sheet ? '' : sheet === 'help' ? helpSheet(shown(screen)) : sheet === 'near' ? callSheet() : sheet === 'door' ? doorSheet(posted ? near!.ticket : null) : sheet === 'lost' ? lostSheet : menu(shelf, shown(screen), menuState, solo ? 'solo' : near || guesting ? 'near' : 'far');
  if (drawn.get('over') === html) return;
  put('over', html); if (sheet === 'near') void callFriend(); else noCamera();
  const input = document.getElementById('guest') as HTMLInputElement | null; if (input) { input.value = typed; if (focused) input.focus(); }
  const opened = document.querySelector('.sheet'); if (opened) opened.scrollTop = top;
}
function runClocks() {
  for (const el of document.querySelectorAll<HTMLElement>('.clock:not([data-on])')) {
    el.dataset.on = '1'; const left = Math.max(0, +el.dataset.until! - Date.now());
    el.animate([{ transform: `scaleX(${Math.min(1, left / +el.dataset.limit!)})` }, { transform: 'scaleX(0)' }], { duration: left, fill: 'forwards' });
  }
}
let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(text: string) {
  document.querySelector('.toast')?.remove(); const t = document.createElement('div'); t.className = 'toast'; t.role = 'status'; t.textContent = text; document.body.append(t);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.remove(), 2600);
}

// ---------- 받은 메시지 ----------
const handlers = {
  message(msg: ServerMessage) {
    if (msg.type === 'live') feed.got(msg);
    else if (msg.type === 'sign') signs.got(msg);
    else if (msg.type === 'view') {
      const old = screen; clockOffset = msg.now - Date.now(); before = old && { room: old.room, view: old.view }; screen = msg; const v = msg.room, key = `${v.game.id}.${v.round}.${v.turn?.no}.${v.phase}`, fresh = key !== turnKey, my = v.phase === 'playing' && v.me !== null && !v.turn!.live && v.turn!.seats.includes(v.me);
      if (fresh) {
        turnKey = key; stage?.play.turned?.(shown(msg)); document.title = my ? `내 차례 · ${o.name}` : o.name;
        if (my) { live.textContent = screenOf(shelf, v.game.id)?.myTurn?.(msg.view) ?? '내 차례예요.'; if (!solo && document.hidden) navigator.vibrate?.(200); }
      }
      if (!solo) for (const g of msg.host?.invites ?? []) if (g.online && !known.has(g.id)) { if (seenHost) toast(`${g.name} 님이 들어왔어요`); known.add(g.id); }
      if (msg.host) seenHost = true;
      draw(); if (stage) announce(shown(msg), stage.play.news?.(shown(msg)) ?? 0);
    } else if (msg.type === 'invited') {
      menuState.links[msg.member] = `${location.origin}/r/${roomId}#${msg.member}.${msg.secret}`; menuState.opened = msg.member; saveLinks(); drawMenu();
    } else if (msg.type === 'waitingDevice') page(message('방장을 기다려요', '이 링크는 다른 기기에서 이미 쓰고 있어요. 방장이 허용하면 바로 들어가요.', null));
    else if (msg.type === 'error') {
      if (msg.code === 'BAD_INVITE') { channel?.stop(); page(message('들어갈 수 없어요', '취소됐거나 잘못된 링크예요. 방장에게 새 링크를 받아 주세요.', null)); }
      else if (msg.code === 'NO_ROOM') { channel?.stop(); if (solo) { store.set('solo', null); showHome(); } else if (near) { forgetNear(); showHome(); } else store.set('lastRoom', null), page(message('방이 없어요', '모두 나간 지 30분이 지나 방이 닫혔어요.', ['gohome', '첫 화면으로'])); }
      else if (msg.code === 'FULL') { if (guesting && !screen) page(message('자리가 없어요', '방에 들어올 수 있는 사람이 꽉 찼어요.', ['gohome', '첫 화면으로'])); else toast('초대는 11명까지 만들 수 있어요'); }
      else if (msg.code === 'OLD_APP') { channel?.stop(); page(message('게임 파일이 달라요', '방장이 가진 게임 파일을 다시 받아서 열어 주세요.', ['gohome', '첫 화면으로'])); }
      else if (msg.code === 'BAD_ACTION') toast('할 수 없는 행동이에요');
    }
  },
  closed(reason: string) {
    const text: Record<string, [string, string]> = {
      revoked: ['연결이 끊겼어요', '방장이 이 링크를 취소했어요.'], otherDevice: ['다른 기기로 옮겼어요', '이제 다른 기기에서 하고 있어요.'],
      denied: ['들어가지 못했어요', '방장이 이 기기를 허용하지 않았어요.'], expired: ['방이 닫혔어요', '오래 비어 있어서 방이 사라졌어요.'], busy: ['연결을 정리했어요', '열린 화면이 너무 많아요. 새로고침하면 다시 들어와요.'],
    };
    screen = before = null; page(message(...text[reason], null));
  },
  online(yes: boolean) {
    online = yes; clearTimeout(lostTimer); if (yes && sheet === 'lost') sheet = null;
    if (!yes && guesting) lostTimer = setTimeout(() => { if (!online && screen) { sheet = 'lost'; draw(); } }, 15_000); // 금방 돌아오면 아무 말도 하지 않는다
    draw();
  },
};
let lostTimer: ReturnType<typeof setTimeout> | undefined;
const known = new Set<string>(); let seenHost = false;
const saveLinks = () => store.set(`links.${roomId}`, JSON.stringify(menuState.links));
let spare: number = policy.door.burst, spentAt = 0;
const send = (c: ClientCommand): void => {
  const now = Date.now(), { burst, perSec } = policy.door; spare = Math.min(burst, spare + Math.max(0, now - spentAt) / 1000 * perSec); spentAt = now;
  // 방장이 메뉴에서 고른 것은 버리지 않고 조금 뒤에 보낸다. 그럴 자리를 하나 남겨 둔다
  if (spare >= (c.type === 'host' ? 1 : 2)) { spare--; channel?.send(c); } else if (c.type === 'host') setTimeout(() => send(c), 1000 / perSec);
}, host = (action: HostAction) => send({ type: 'host', action });

function enter(id: string, link: Link) {
  roomId = id; solo = false; menuState.links = store.json<Record<string, string>>(`links.${id}`) ?? {}; store.set(`room.${id}`, JSON.stringify(link)); store.set('lastRoom', id); menuState.mine = `${location.origin}/r/${id}#${link.member}.${link.secret}`;
  // 주소창에 비밀값을 남기지 않는다. 방장이 주소를 그대로 복사해 보내면 받은 사람이 방장이 된다
  if (store.kept(`room.${id}`)) history.replaceState(null, '', `/r/${id}`);
  page(message('들어가는 중', '방에 연결하고 있어요.', null)); channel = openRoom(id, link, handlers);
}
const setup = () => roomOf(shelf, first);
const remember = () => { const { name, game, size, levels, settings } = first; store.set('prefs', JSON.stringify({ name, game, size, levels, settings })); first.before = true; };
async function startSolo(fresh: boolean) {
  solo = true; online = true; if (fresh) remember();
  channel = await openSolo(shelf.logics, handlers, fresh ? { ...setup(), name: first.name || '나' } : null);
}
// ---------- 같은 와이파이 ----------
const noCamera = () => { camera?.(); camera = null; }, nearSay = (t: string) => { const el = document.getElementById('near-say'); if (el) el.textContent = t; };
/** 카메라 화면 대신 사진 찍기 버튼을 내놓는다 */
const byPhoto = (video: HTMLElement, say: string) => { video.hidden = true; document.getElementById('shoot')!.hidden = false; nearSay(say); };
async function photoTaken(input: HTMLInputElement) {
  const photo = input.files?.[0]; if (!photo) return; nearSay('사진에서 QR을 읽고 있어요.'); const text = await readPhoto(photo); input.value = ''; if (!input.isConnected) return;
  if (!text) return nearSay('사진에서 QR을 못 읽었어요. QR이 가운데에 크게 나오도록, 흔들리지 않게 다시 찍어 주세요.');
  if (sheet === 'near') { if (!await heard(text) && !codeIn(text, 'n') && !codeIn(text, 'a')) nearSay('우리 게임의 QR이 아니에요. 친구 화면에 나온 QR을 찍어 주세요.'); return; }
  const c = ticketIn(text); if (c) void joinCall(c); else nearSay(codeIn(text, 'a') ? '그건 친구의 QR이에요. 방장 화면의 QR을 찍어 주세요.' : '우리 게임의 QR이 아니에요. 방장 화면의 QR을 찍어 주세요.');
}
async function startNear(fresh: boolean) {
  solo = false; online = true; posted = null; byHand = false; if (fresh) remember(); seenHost = false; known.clear();
  channel = near = await openNear(shelf.logics, handlers, fresh ? setup() : null, () => { nearSay('들어왔어요. 다음 친구도 이 QR을 찍으면 돼요.'); if (sheet === 'near') void newCall(); else calling = ''; }, yes => { posted = yes; if (yes && sheet === 'near' && !byHand) sheet = 'door'; else if (!yes && sheet === 'door') sheet = 'near'; draw(); });
  sheet = posted === false ? 'near' : 'door'; draw(); setTimeout(() => { if (sheet === 'door' && !posted) { sheet = 'near'; draw(); } }, policy.near.postMs);
}
/** 링크로 바로 들어올 수 있는지. null은 아직 모름 */
let posted: boolean | null = null, byHand = false;
/** 지금 QR에 나온 초대. 아직 아무도 안 쓴 것 */
let calling = '';
async function newCall(keep = false) { if (!near) return; if (!keep || !calling) calling = await near.call(); const el = document.getElementById('qr'); if (el) el.innerHTML = qr(callUrl(calling)); }
/** 보낸 초대는 그 친구 것이다. 답이 늦게 와도 받게 두고, 화면에는 새 QR을 띄운다 */
async function sendCall(how: () => ReturnType<typeof sendText>) {
  const r = await how(); if (r === 'no') return nearSay('보내지 못했어요. QR로 이어 주세요.');
  nearSay(r === 'sent' ? '보냈어요. 친구가 보낸 답을 아래에 붙여 넣거나, 친구 QR을 찍어 주세요.' : r === 'saved' ? '게임 파일을 폰에 받았어요. 메신저에서 그 파일을 보내 주세요.' : '복사했어요. 메신저에 붙여 넣어 보내 주세요.'); await newCall();
}
async function heard(text: string) {
  const code = codeIn(text, 'a'); if (!code || !near) { if (codeIn(text, 'n')) nearSay('그건 방장의 QR이에요. 친구 화면에 나온 QR을 찍어 주세요.'); return false; }
  const r = await near.answer(code); if (r === 'ok') nearSay('읽었어요. 잇는 중이에요.'); else if (r === 'old') nearSay('이미 지나간 QR이에요. 친구가 위의 새 QR을 다시 찍어 주세요.'); return r === 'ok';
}
/** 카메라를 먼저 켠다. 카메라를 허락한 페이지라야 브라우저가 같은 와이파이 안의 주소를 알려 줘서 더 잘 이어진다 */
async function callFriend() {
  noCamera(); const video = document.getElementById('cam') as HTMLVideoElement | null; if (!video) return; let last = '';
  const stop = await scan(video, t => { if (t !== last) { last = t; void heard(t); } }); if (sheet !== 'near') return stop?.();
  camera = stop; if (!stop) byPhoto(video, ''); await newCall(true);
}
async function scanCall(say = '') {
  noCamera(); page(scanPage(say)); const video = document.getElementById('cam') as HTMLVideoElement;
  const stop = await scan(video, t => { const c = ticketIn(t); if (c) { noCamera(); void joinCall(c); } }); if (!video.isConnected) return stop?.();
  camera = stop; if (!stop) byPhoto(video, say);
}
async function joinCall(code: string, rename = false) {
  channel?.stop(); channel = near = null; screen = null; sheet = null; solo = false; online = true; guesting = { code, copy: '' }; first.friends = first.near = true;
  if (rename || (!first.name && !knowsNear(code))) return page(`<div class="home ask-one"><h2>내 이름은요?</h2><form class="stackv" data-form="near-name"><input type="text" id="name" maxlength="12" autocomplete="nickname" aria-label="내 이름" value="${esc(first.name)}" placeholder="테이블에서 쓸 이름"><button class="go">다음</button></form></div>`);
  page(message('잠시만요', '방에 들어갈 준비를 하고 있어요.', null)); const g = await joinNear(handlers, code, first.name || '친구').catch(() => null);
  if (g && g.answer === null) {
    channel = g; page(message('들어가는 중', '방장에게 연결하고 있어요.', null));
    setTimeout(() => { if (channel === g && !screen && online) page(message('아직 연결하고 있어요', '방장과 같은 와이파이인지, 방장 화면이 켜져 있는지 봐 주세요. 이어지면 바로 들어가요.', ['gohome', '첫 화면으로'])); }, 12_000); return;
  }
  if (!g) return page(message('QR을 읽지 못했어요', '방장 화면의 QR을 다시 찍어 주세요.', ['near-scan', 'QR 찍기']));
  const back = g.answer!; channel = g; guesting.copy = answerUrl(back); page(answerPage(knowsNear(code) ? null : esc(first.name || '친구'), back));
}
const typed = (id: string) => (document.getElementById(id) as HTMLInputElement).value.trim();
/** 같은 페이지의 방이면 바로 들어가고, 다른 곳이면 그 주소를 열어 준다 */
function openLink(u: URL) { if (u.origin === location.origin && first.server) { history.pushState(null, '', u); void boot(); } else showStart({ ...goTo(first, 'open'), link: u.href }); }

// ---------- 누르기 ----------
const actions: Record<string, (el: HTMLElement) => void> = {
  choose: el => { if (el.dataset.what === 'near' && el.dataset.k === 'join') void scanCall(); else showStart(choose(look, first, el.dataset.what!, el.dataset.k!)); }, 'near-back': () => { noCamera(); if (first.step === 'near') showStart(first); else showHome(); }, onward: () => showStart(next(look, first)), previous: () => showStart(previous(look, first)),
  same: () => showStart(goTo(first, first.friends && !first.name ? 'name' : 'check')), rejoin: () => { history.pushState(null, '', `/r/${first.back}`); void boot(); },
  size: el => host({ do: 'setSize', size: +el.dataset.k! }),
  'near-make': () => { if (!first.name) return showStart({ ...goTo(first, 'name'), editing: true, error: '친구들이 알아볼 이름을 적어 주세요.' }); void startNear(true); }, 'near-resume': () => void startNear(false),
  'near-open': () => { sheet = posted && !byHand ? 'door' : 'near'; draw(); }, 'near-hand': () => { byHand = true; sheet = 'near'; draw(); },
  'door-send': async () => { const r = await sendText(o.name, '같은 와이파이에서 게임하자!', doorUrl(near!.ticket)); nearSay(r === 'copied' ? '링크를 복사했어요. 메신저에 붙여 넣어 보내 주세요.' : r === 'sent' ? '보냈어요. 친구가 누르면 바로 들어와요.' : ''); }, 'near-close': () => { sheet = null; noCamera(); draw(); }, 'near-scan': () => void scanCall(),
  'near-name': () => { void joinCall(guesting!.code, true); },
  'near-send': () => void sendCall(() => sendText(o.name, '같은 와이파이에서 게임하자!', callUrl(calling))), 'near-file': () => void sendCall(() => sendGame('n' + calling)),
  'near-reply': async () => { const r = await sendText(o.name, '방장이 이 답을 게임에 붙여 넣으면 들어가요', guesting!.copy); toast(r === 'copied' ? '복사했어요. 방장에게 메신저로 보내 주세요' : r === 'sent' ? '보냈어요. 이 화면을 켜 두세요' : '보내지 못했어요. 방장에게 QR을 보여 주세요'); },
  solo: () => void startSolo(true), resume: () => void startSolo(false),
  create: async () => {
    if (!first.name) return showStart({ ...goTo(first, 'name'), editing: true, error: '친구들이 알아볼 이름을 적어 주세요.' });
    const key = (document.getElementById('roomkey') as HTMLInputElement | null)?.value; remember(); showStart({ ...first, busy: true, error: '' });
    const r = await createRoom({ ...setup(), key });
    if (typeof r === 'string') {
      showStart({ ...first, busy: false, error: r === 'BAD_KEY' ? '방장 암호가 맞지 않아요.' : '방을 만들지 못했어요. 잠시 뒤 다시 눌러 주세요.' });
      const again = document.getElementById('roomkey') as HTMLInputElement | null; if (again && r !== 'BAD_KEY') again.value = key ?? ''; return;
    }
    first.busy = false; history.replaceState(null, '', `/r/${r.roomId}#${r.link.member}.${r.link.secret}`); sheet = 'menu'; enter(r.roomId, r.link);
  },
  accept: () => { const i = invited!; enter(i.roomId, i.link); }, gohome: () => { if (location.pathname.startsWith('/r/')) location.href = '/'; else showHome(); }, home: () => showHome(),
  menu: () => { sheet = 'menu'; menuState.confirm = null; draw(); }, about: () => { page(about({ app: o.name, source: o.source, license: o.license }, document.getElementById('licenses')?.textContent?.trim() ?? '')); document.documentElement.scrollTop = 0; },
  answer: el => { const k = screen!.host!.asking[0]; if (k) host({ do: 'answer', ...k, allow: el.dataset.k === 'yes' }); },
  'call-seat': el => host({ do: 'call', seat: +el.dataset.k! }), 'call-any': () => { host({ do: 'call', seat: null }); sheet = null; draw(); toast('다른 사람을 불렀어요'); },
  sound: el => { setSound(el.dataset.k === 'on'); draw(); ring('knock'); }, help: () => { sheet = 'help'; draw(); document.querySelector<HTMLElement>('.sheet [data-do=close]')?.focus(); }, close: () => { sheet = null; draw(); },
  next: () => send({ type: 'next' }), sit: () => { sheet = null; send({ type: 'sit' }); draw(); }, leave: () => { sheet = null; send({ type: 'leave' }); draw(); },
  game: el => host({ do: 'setGame', game: el.dataset.k! }), level: el => host({ do: 'setLevels', levels: toggle(screen!.host!.levels, el.dataset.k!) as Level[] }),
  allow: el => host({ do: 'allowDevice', member: el.dataset.k!, allow: true }), deny: el => host({ do: 'allowDevice', member: el.dataset.k!, allow: false }),
  reissue: el => host({ do: 'reissue', member: el.dataset.k! }), revoke: el => sure(el.dataset.k!, () => host({ do: 'revoke', member: el.dataset.k! })),
  end: () => sure('end', () => { sheet = null; host({ do: 'end' }); if (screen!.room.phase === 'playing') toast('이번 판이 끝나면 결과를 보여 드려요'); }), restart: () => host({ do: 'restart' }),
  copy: async el => { const link = menuState.links[el.dataset.k!]; try { await navigator.clipboard.writeText(link); toast('링크를 복사했어요. 이 친구에게만 보내 주세요'); } catch { menuState.opened = el.dataset.k!; drawMenu(); toast('아래 링크를 길게 눌러 복사해 주세요'); } },
  'copy-mine': async () => { try { await navigator.clipboard.writeText(menuState.mine); toast('방장 링크를 복사했어요. 나만 쓰세요'); } catch { menuState.opened = 'mine'; drawMenu(); } },
  share: el => { void navigator.share({ title: o.name, url: menuState.links[el.dataset.k!] }).catch(() => {}); },
};
const toggle = (list: string[], k: string) => { const next = list.includes(k) ? list.filter(x => x !== k) : [...list, k]; return next.length ? next : list; };
function sure(what: string, go: () => void) { if (menuState.confirm === what) { menuState.confirm = null; go(); } else menuState.confirm = what; drawMenu(); }

document.addEventListener('click', e => {
  const t = e.target as HTMLElement, el = t.closest<HTMLElement>('[data-do]'); if (!el) return;
  if (el.classList.contains('shade') && t !== el) return; // 메뉴 안쪽을 누른 것은 닫기가 아니다
  // 게임이 적어 둔 설정, 앱의 버튼, 게임의 버튼 순서로 찾는다
  if (el.dataset.field !== undefined) { const { game, settings } = screen!.room.next, f = screenOf(shelf, game)!.fields.find(x => x.key === el.dataset.do)!; return host({ do: 'setSettings', settings: f.set(settings, el.dataset.k!) }); }
  (actions[el.dataset.do!] ?? stage?.play.on[el.dataset.do!])?.(el);
});
document.addEventListener('pointerdown', wake); document.addEventListener('click', wake, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheet) actions.close(app); });
document.addEventListener('input', e => { const stale = stage?.play.input?.(e.target as HTMLInputElement); if (stale) drawn.delete(stale); });
const forms: Record<string, () => void> = {
  name: () => { const name = typed('name'); showStart(name ? next(look, { ...first, name }) : { ...first, error: '친구들이 알아볼 이름을 적어 주세요.' }); },
  'near-name': () => { const name = typed('name'); if (!name || !guesting) return; first.name = name; store.set('prefs', JSON.stringify({ ...prefs, name })); void joinCall(guesting.code); },
  'near-answer': () => { const text = typed('near-text'); void heard(text).then(ok => { if (!codeIn(text, 'a')) nearSay('우리 게임의 코드가 아니에요. 친구가 보낸 글을 끝까지 붙여 넣어 주세요.'); if (ok) (document.getElementById('near-text') as HTMLInputElement | null)!.value = ''; }); },
  'near-call': () => { const c = ticketIn(typed('near-text')); if (c) { noCamera(); void joinCall(c); } else nearSay('우리 게임의 코드가 아니에요. 방장이 보낸 글을 끝까지 붙여 넣어 주세요.'); },
  join: () => { const text = typed('invite'), u = inviteIn(text); if (u) openLink(u); else showStart({ ...first, link: text, error: '초대 링크가 아니에요. 방장이 보낸 링크를 처음부터 끝까지 복사해 주세요.' }); },
  server: () => { const text = typed('address'), u = urlIn(text); if (!u) return showStart({ ...first, address: text, error: '링크가 맞지 않아요. https로 시작하는 링크를 넣어 주세요.' }); first.address = u.origin; store.set('server', u.origin); openLink(inviteIn(text) ?? new URL(u.origin)); },
};
document.addEventListener('change', e => { const el = e.target as HTMLInputElement; if (el.id === 'photo') void photoTaken(el); });
document.addEventListener('submit', e => {
  e.preventDefault(); const act = forms[(e.target as HTMLElement).dataset.form!]; if (act) return act();
  const input = document.getElementById('guest') as HTMLInputElement | null, name = input?.value.trim(); if (!input || !name) return;
  input.value = ''; host({ do: 'invite', name });
});

// ---------- 시작 ----------
let opened = false;
/** 메신저로 받은 답 링크를 누르면 새 창이 열린다. 같은 브라우저에서 방을 켜 둔 창에 넘겨준다 */
const wire = (() => { try { return new BroadcastChannel(o.storage + 'answers'); } catch { return null; } })();
wire?.addEventListener('message', e => { const code = typeof e.data?.answer === 'string' ? e.data.answer as string : null; if (code && near) void near.answer(code).then(r => { if (r === 'ok') wire.postMessage({ took: code }); }); });
const passOn = (code: string) => new Promise<boolean>(done => { if (!wire) return done(false); const t = setTimeout(() => done(false), 1500); wire.addEventListener('message', e => { if (e.data?.took === code) { clearTimeout(t); done(true); } }); wire.postMessage({ answer: code }); });
async function boot() {
  const called = ticketIn(location.hash) ?? (opened ? null : ticketIn(callInFile())), answered = codeIn(location.hash, 'a'); opened = true;
  if (called || answered) {
    if (location.hash && !(called && called.length < 80)) history.replaceState(null, '', location.pathname); void serverInfo().then(s => { first.server = s; });
    if (!called && await passOn(answered!)) return page(message('방장 화면으로 전했어요', '게임을 켜 둔 화면으로 돌아가 보세요. 이 창은 닫아도 돼요.', null));
    if (!called) return page(message('방장이 찍을 QR이에요', '카메라 앱이 아니라, 방장 화면의 "친구 부르기"에서 찍어야 해요.', ['gohome', '첫 화면으로']));
    return nearPossible() ? joinCall(called) : page(message('이 브라우저로는 안 돼요', '크롬이나 사파리로 다시 열어 주세요.', null));
  }
  const at = location.pathname.match(/^\/r\/([0-9a-f]{32})$/);
  if (at) {
    const [member, secret] = location.hash.slice(1).split('.'), saved = store.json<Link>(`room.${at[1]}`), link = member && secret ? { member, secret } : saved;
    if (!link) return page(message('초대 링크가 필요해요', '방장이 보낸 링크를 끝까지 복사했는지 확인해 주세요.', ['gohome', '첫 화면으로']));
    if (saved && saved.member === link.member && saved.secret === link.secret) return enter(at[1], link); // 이 브라우저에서 들어왔던 방은 바로 돌아간다
    invited = { roomId: at[1], link }; return page(message('초대를 받았어요', '입장을 누르면 이 링크는 이 기기에서만 쓸 수 있어요. 카카오톡에서 열었다면, 계속 쓸 브라우저로 옮긴 뒤 눌러 주세요.', ['accept', '입장']));
  }
  showHome(); const server = await serverInfo(); if (!server) return;
  first.server = server; first.back = lastRoom(); if (!channel && (first.step === 'mode' || first.step === 'friends')) showStart(first);
}
void boot();
addEventListener('hashchange', () => { if (ticketIn(location.hash)) void boot(); });
addEventListener('beforeunload', e => { if (near) e.preventDefault(); }); // 방장이 실수로 닫으면 모두 멈춘다
/** 함께 치는 동안에는 화면이 저절로 꺼지지 않게 한다 */
let lit: WakeLockSentinel | null = null;
async function keepLit() { if (solo || !channel || document.hidden || lit) return; try { lit = await navigator.wakeLock.request('screen'); lit.addEventListener('release', () => { lit = null; }); } catch { /* 안 되면 폰 설정대로 */ } }
document.addEventListener('visibilitychange', () => void keepLit()); document.addEventListener('click', () => void keepLit());
}
