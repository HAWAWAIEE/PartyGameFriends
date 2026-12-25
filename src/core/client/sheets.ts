import type { GameResult, HostPanel, MemberView } from '../contracts/index.ts';
import { esc, pick, soundOn, type Shown } from '../screen/index.ts';
import { farShelf, LEVELS, screenOf, screensIn, sizesOf, type Shelf } from './setup.ts';

export interface MenuState { links: Record<string, string>; mine: string; opened: string | null; canShare: boolean; confirm: string | null }
export function menu(shelf: Shelf, p: Shown<unknown>, st: MenuState, mode: 'solo' | 'near' | 'far'): string {
  const solo = mode === 'solo', { room, host } = p, m: MemberView = p.m, now = screenOf(shelf, room.game.id)!, next = screenOf(shelf, room.next.game)!, set = room.next.settings;
  const open = room.seats.filter(s => s?.out && s.kind === 'ai' && !s.next && !host?.asking.some(k => k.seat === s.seat)).length;
  const guests = host?.invites.filter(i => i.state !== 'revoked') ?? [];
  const guest = (g: HostPanel['invites'][number]) => {
    const status = g.waitingDevice ? '새 기기에서 들어오려고 해요' : g.state === 'issued' ? '아직 안 들어왔어요' : g.online ? (g.seated ? '게임 중' : '구경 중') : '연결 끊김', link = st.links[g.id];
    const open = st.opened === g.id;
    return `<div class="guest"><div><strong>${esc(g.name)}</strong><span>${status}</span></div>
      <div>${g.waitingDevice ? `<button class="go small" data-do="allow" data-k="${g.id}">허용</button><button class="small" data-do="deny" data-k="${g.id}">거절</button>` : ''}
      ${mode === 'far' && link && g.state === 'issued' ? `<button class="go small" data-do="copy" data-k="${g.id}">링크 복사</button>${st.canShare ? `<button class="small" data-do="share" data-k="${g.id}">보내기</button>` : ''}` : ''}
      ${mode === 'far' ? `<button class="quiet small" data-do="reissue" data-k="${g.id}">새 링크</button>` : ''}<button class="quiet small" data-do="revoke" data-k="${g.id}">${st.confirm === g.id ? '정말 내보내기' : '내보내기'}</button></div>
      ${open && link ? `<div class="link">${esc(link)}</div>` : ''}</div>`;
  };
  return `<div class="shade" data-do="close"><div class="sheet" role="dialog" aria-modal="true" aria-label="메뉴"><header><h2>메뉴</h2><button class="quiet small" data-do="close">닫기</button></header>
    ${host && mode === 'near' ? `<section class="stackv"><strong>친구</strong><button class="go" data-do="near-open">QR로 친구 부르기</button>${guests.map(guest).join('')}</section>` : ''}
    ${host && mode === 'far' ? `<section class="stackv"><strong>친구 초대</strong><p class="hint">친구마다 링크를 따로 만들어요. 링크는 처음 연 기기에서만 쓸 수 있어요.</p>
      <form class="pick" data-form="invite"><input type="text" id="guest" maxlength="12" placeholder="친구 이름" aria-label="친구 이름"><button class="go" style="flex:none">링크 만들기</button></form>${guests.map(guest).join('')}</section>
    <section class="stackv"><strong>내 방장 링크</strong><p class="hint">내가 다른 기기로 옮길 때만 써요. 받은 사람이 방장이 되니, 친구에게는 보내지 마세요.</p>
      <button class="quiet" data-do="copy-mine">방장 링크 복사</button>${st.opened === 'mine' ? `<div class="link">${esc(st.mine)}</div>` : ''}</section>` : ''}
    ${host ? `<section class="stackv"><strong>게임</strong>${pick('game', [next.id], screensIn(mode === 'far' ? farShelf(shelf) : shelf).map(g => [g.id, g.name]))}${next !== now && room.phase !== 'idle' ? `<p class="hint">다음 판부터 ${next.name}예요.</p>` : ''}</section>
      ${next.fields.filter(f => f.when?.(set) ?? true).map(f => `<section class="stackv"><strong>${f.label}</strong>${pick(f.key, [f.get(set)], f.choices(set).map(([k, t]) => [k, t]), ' data-field')}${f.note ? `<p class="hint">${f.note}</p>` : ''}</section>`).join('')}
      <section class="stackv"><strong>모두 몇 명</strong>${pick('size', [String(room.next.size)], sizesOf(shelf, next.id).map(n => [String(n), String(n)]))}</section>
      <section class="stackv"><strong>새로 앉는 AI의 실력대</strong>${pick('level', host.levels, LEVELS)}</section>
      <p class="hint">바꾼 것은 다음 판부터 적용돼요.</p>` : ''}
    ${host && open ? `<section class="stackv"><strong>탈락한 자리 ${open}개</strong><button class="quiet" data-do="call-any">다른 사람 부르기</button></section>` : ''}
    <section class="stackv"><strong>소리</strong>${pick('sound', [soundOn() ? 'on' : 'off'], [['on', '켜기'], ['off', '끄기']])}</section>
    <section class="stackv">${now.record ? `<p>${now.record(p.view)}</p>` : ''}
      ${!solo ? (m.seated ? '<button class="quiet" data-do="leave">자리에서 일어나기</button>' : '<button class="quiet" data-do="sit">자리에 앉기</button>') : ''}
      ${host ? `<button class="quiet" data-do="end">${st.confirm === 'end' ? '정말 끝내기' : '게임 끝내고 결과 보기'}</button>` : ''}
      ${mode !== 'far' ? '<button class="quiet" data-do="home">첫 화면으로</button>' : ''}</section></div></div>`;
}

/** 게임을 여럿 했으면 게임마다 나눠 보여 준다 */
export function ending(shelf: Shelf, results: GameResult[], host: boolean, solo: boolean): string {
  const parts = results.flatMap(r => { const g = screenOf(shelf, r.game); return g && g.v === r.v ? [(results.length > 1 ? `<h2>${g.name}</h2>` : '') + g.results(r.outcome)] : []; });
  return `<div class="end"><h1>오늘의 결과</h1>${parts.join('') || '<p>아직 끝낸 판이 없어요.</p>'}
    ${host ? '<button class="go" data-do="restart">다시 시작</button>' : '<p class="hint">방장이 다시 시작하면 바로 이어져요.</p>'}${solo ? '<button class="quiet" data-do="home">첫 화면으로</button>' : ''}</div>`;
}
/** 이 앱과 함께 쓰는 라이브러리의 라이선스. 게임 중에는 볼 일이 없어서 첫 화면 구석에서만 연다. 글은 빌드가 페이지에 넣어 둔다 */
export const about = (o: { app: string; source: string; license: string }, text: string) => `<div class="home ask-one"><header><button class="quiet small" data-do="home">뒤로</button></header><h2>오픈소스 정보</h2>
  <p>${esc(o.app)}, ${esc(o.license)}<br><a href="${esc(o.source)}" target="_blank" rel="noopener noreferrer">소스 코드</a></p><pre class="licenses">${esc(text)}</pre></div>`;
