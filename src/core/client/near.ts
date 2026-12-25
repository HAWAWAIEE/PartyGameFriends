// 같은 와이파이 방의 화면: QR을 그리고, 카메라로 읽는다. 잇는 일은 host가 한다.
import jsQR from 'jsqr';
import qrcode from 'qrcode-generator';

let app = '', web = '';
/** 앱의 이름. 게임 파일의 이름과 초대 코드의 앞부분에 쓴다 */
export const nameApp = (name: string, at: string) => { app = name; web = at; };

/** 인터넷에서 연 페이지인지, 받은 파일을 폰에서 바로 연 것인지 */
export const online = () => /^https?:$/.test(location.protocol);
/** QR에 담는 앞부분. 인터넷 페이지면 그 링크라서 카메라 앱으로 찍어도 열린다. 파일이면 게임 안에서 찍거나 붙여 넣는다 */
const here = () => online() ? location.href.split(/[?#]/)[0] : app;
/** 처음 받은 모습 그대로의 게임. 화면을 그리기 전에 떠 둔다. 파일 하나로 된 판일 때만 있다 */
const SOURCE = document.querySelector('script[src]') ? null : '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
const CALL = 'friend-call';
/** 파일에 담겨 온 초대 */
export const callInFile = () => document.querySelector<HTMLMetaElement>(`meta[name="${CALL}"]`)?.content ?? '';
/** 초대를 담은 게임 파일. 친구가 열면 바로 참가 화면이 나온다 */
function gameFile(code: string): File | null {
  if (!SOURCE) return null; const clean = SOURCE.replace(new RegExp(`<meta name="${CALL}"[^>]*>`), '');
  return new File([clean.replace('<head>', `<head><meta name="${CALL}" content="#${code}">`)], `${app}.html`, { type: 'text/html' });
}
export async function copyText(t: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(t); return true; } catch { /* 파일로 연 페이지에서는 예전 방법으로 */ }
  const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.append(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* 못 함 */ } a.remove(); return ok;
}
type Sent = 'sent' | 'copied' | 'saved' | 'no';
/** 원하는 메신저로 보낸다. 공유 창이 없으면 복사한다 */
export async function sendText(title: string, text: string, link: string): Promise<Sent> {
  const data: ShareData = online() ? { title, text, url: link } : { title, text: `${text}\n${link}` };
  if (typeof navigator.share === 'function') try { await navigator.share(data); return 'sent'; } catch (e) { if ((e as Error).name === 'AbortError') return 'no'; }
  return await copyText(link) ? 'copied' : 'no';
}
export async function sendGame(code: string): Promise<Sent> {
  const file = gameFile(code); if (!file) return 'no';
  if (navigator.canShare?.({ files: [file] })) try { await navigator.share({ files: [file], title: app }); return 'sent'; } catch (e) { if ((e as Error).name === 'AbortError') return 'no'; }
  try { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove(); return 'saved'; } catch { return 'no'; }
}
export const hasFile = SOURCE !== null;
/** 누르거나 폰 카메라로 찍으면 바로 들어오는 링크 */
export const doorUrl = (ticket: string) => `${online() ? here() : web}#j${ticket}`;
export const callUrl = (code: string) => `${here()}#n${code}`, answerUrl = (code: string) => `${here()}#a${code}`;
/** 방장의 초대: 바로 들어오는 링크(j)거나, 손으로 잇는 QR(n) */
export const ticketIn = (text: string) => text.trim().match(/#j([\w-]{27})(?:\s|$)/)?.[1] ?? codeIn(text, 'n');
/** 읽은 글에서 우리 코드만 꺼낸다. n은 방장이 부르는 QR, a는 친구의 답 */
export const codeIn = (text: string, kind: 'n' | 'a') => text.trim().match(new RegExp(`#${kind}([\\w-]{80,2000})(?:\\s|$)`))?.[1] ?? null;
/** 폰끼리 이을 수 있는 페이지인지. 다른 페이지 안에 든 화면에서는 브라우저가 막는다 */
export const nearPossible = () => typeof RTCPeerConnection !== 'undefined' && window.self === window.top && !('claude' in window);

export function qr(text: string): string {
  const q = qrcode(0, 'L'); q.addData(text); q.make(); const n = q.getModuleCount(), edge = 4; let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) { let w = 1; while (x + w < n && q.isDark(y, x + w)) w++; d += `M${x + edge} ${y + edge}h${w}v1h-${w}z`; x += w - 1; }
  return `<svg class="qr" viewBox="0 0 ${n + edge * 2} ${n + edge * 2}" shape-rendering="crispEdges" role="img" aria-label="QR 코드"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/** 카메라를 켜고, 글이 읽힐 때마다 알려 준다. 카메라를 못 쓰면 false */
export async function scan(video: HTMLVideoElement, read: (text: string) => void): Promise<(() => void) | null> {
  let stream: MediaStream; try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false }); } catch { return null; }
  const stop = () => { clearInterval(timer); for (const t of stream.getTracks()) t.stop(); video.srcObject = null; };
  video.srcObject = stream; video.setAttribute('playsinline', ''); video.muted = true; void video.play().catch(() => {});
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true })!; let busy = false;
  const timer = setInterval(() => {
    if (busy || !video.videoWidth || !video.isConnected) { if (!video.isConnected) stop(); return; } busy = true;
    const k = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight)); canvas.width = Math.round(video.videoWidth * k); canvas.height = Math.round(video.videoHeight * k);
    pen.drawImage(video, 0, 0, canvas.width, canvas.height); const p = pen.getImageData(0, 0, canvas.width, canvas.height), hit = jsQR(p.data, p.width, p.height, { inversionAttempts: 'dontInvert' }); busy = false; if (hit?.data) read(hit.data);
  }, 180);
  return stop;
}

/** 찍은 사진 한 장에서 QR을 읽는다. 받은 파일로 연 페이지는 카메라 화면을 못 쓰지만, 카메라 앱으로 찍은 사진은 받을 수 있다.
 *  얼마나 가까이 찍었는지 모르니 크기를 바꿔 가며, 그다음 가운데만 잘라 본다 */
const LOOKS = [[1, 1000], [1, 1600], [.6, 1000], [1, 640], [.6, 1600], [.35, 1000]] as const;
export async function readPhoto(photo: Blob): Promise<string | null> {
  let picture: ImageBitmap; try { picture = await createImageBitmap(photo); } catch { return null; }
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true })!;
  try {
    for (const [part, side] of LOOKS) {
      const w = picture.width * part, h = picture.height * part, k = Math.min(1, side / Math.max(w, h)); canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
      pen.drawImage(picture, (picture.width - w) / 2, (picture.height - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
      const p = pen.getImageData(0, 0, canvas.width, canvas.height), hit = jsQR(p.data, p.width, p.height, { inversionAttempts: 'dontInvert' }); if (hit?.data) return hit.data;
      await new Promise(r => setTimeout(r));
    }
    return null;
  } finally { picture.close(); }
}
/** 카메라 화면을 못 쓸 때만 보이는 버튼. 누르면 폰의 카메라 앱이 열린다 */
const shoot = '<label class="shoot" id="shoot" hidden>QR 사진 찍기<input type="file" id="photo" accept="image/*" capture="environment" class="hidden-text"></label>';

const paste = (form: string, id: string, label: string) => `<form class="paste" data-form="${form}"><input type="text" id="${id}" autocomplete="off" aria-label="${label}" placeholder="${label}"><button class="small">넣기</button></form>`;
/** 방장이 친구를 부르는 창. 찍거나 누르면 바로 들어온다 */
export const doorSheet = (ticket: string | null) => `<div class="shade" data-do="near-close"><div class="sheet calling" role="dialog" aria-modal="true" aria-label="친구 부르기"><header><h2>친구 부르기</h2><button class="quiet small" data-do="near-close">닫기</button></header>
  <p id="near-say" role="status"></p><div id="door" class="qrbox">${ticket ? qr(doorUrl(ticket)) : '<span class="hint">QR을 만들고 있어요</span>'}</div>
  <p class="hint">폰 카메라로 찍거나 링크를 누르면 바로 들어와요.</p><button class="go" data-do="door-send"${ticket ? '' : ' disabled'}>링크 보내기</button>
  <button class="quiet" data-do="near-hand">안 들어와지면</button></div></div>`;
/** 중계소가 안 될 때, 서로의 QR을 찍어서 손으로 잇는 창 */
export const callSheet = () => `<div class="shade" data-do="near-close"><div class="sheet calling" role="dialog" aria-modal="true" aria-label="친구 부르기"><header><h2>친구 부르기</h2><button class="quiet small" data-do="near-close">닫기</button></header>
  <p id="near-say" role="status"></p>
  <section class="stackv"><strong>1. 초대를 보내요</strong><div id="qr" class="qrbox"><span class="hint">QR을 만들고 있어요</span></div>
    <p class="hint">${online() ? '친구가 폰 카메라로 찍으면 돼요.' : '친구는 게임에서 방에 입장하기를 누르고 찍어요.'}</p>
    <div class="row">${hasFile ? '<button class="go" data-do="near-file">게임 파일 보내기</button>' : ''}<button class="${hasFile ? '' : 'go'}" data-do="near-send">${online() ? '링크 보내기' : '초대 코드 보내기'}</button></div></section>
  <section class="stackv"><strong>2. 친구 화면의 QR을 찍어요</strong><video id="cam" playsinline muted></video>${shoot}${paste('near-answer', 'near-text', '메신저로 받은 답 붙여 넣기')}</section></div></div>`;
/** 친구 화면: 방장에게 보여 줄 답 */
export const answerPage = (name: string | null, code: string) => `<div class="home ask-one"><header><button class="quiet small" data-do="gohome">뒤로</button></header><h2>방장에게 이 QR을 보여 주세요</h2>
  <div class="qrbox">${qr(answerUrl(code))}</div>
  <button class="go" data-do="near-reply">메신저로 답 보내기</button>${name === null ? '' : `<button class="quiet" data-do="near-name">내 이름: ${name}, 바꾸기</button>`}</div>`;
/** 친구가 이 페이지 안에서 방장의 QR을 찍는 화면 */
export const scanPage = (say: string) => `<div class="home ask-one"><header><button class="quiet small" data-do="near-back">뒤로</button></header><h2>방장 화면의 QR을 찍으세요</h2><p id="near-say" role="status">${say}</p><video id="cam" playsinline muted></video>${shoot}${paste('near-call', 'near-text', '메신저로 받은 초대 붙여 넣기')}</div>`;
export const lostSheet = `<div class="shade"><div class="sheet" role="dialog" aria-modal="true" aria-label="연결 끊김"><header><h2>연결이 끊겼어요</h2></header><p>자리와 칩은 그대로 있어요. 저절로 이어지면 이 창이 닫혀요. 안 이어지면 방장 화면의 QR을 다시 찍어 주세요.</p><button class="go" data-do="near-scan">방장 QR 찍기</button></div></div>`;
