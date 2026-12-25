// 모든 접속 방식이 함께 쓰는 실행 순서: 검사 -> 본인 확인 -> 방 -> 저장 -> 보내기 -> 다음 알람
import { parseCommand, parseSnapshot, PROTOCOL, type ClientCommand, type Games, type RoomSnapshot } from '../contracts/index.ts';
import { policy } from '../policy/index.ts';
import { createRoom, nextWake, readable, screensOf, step, type Effect, type FreshInvite, type RoomInput } from '../room/index.ts';
import type { ConnId, RoomAdapter, RoomHost } from './adapter.ts';
import { sha256 } from './sha256.ts';

const hex = (b: Uint8Array) => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const secretText = () => hex(crypto.getRandomValues(new Uint8Array(policy.invite.secretBytes)));
const hash = async (s: string) => { const b = new TextEncoder().encode(s); return hex(crypto.subtle ? new Uint8Array(await crypto.subtle.digest('SHA-256', b)) : sha256(b)); };
export const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
export const newRoomId = secretText;

async function freshInvite(): Promise<FreshInvite & { secret: string }> {
  const secret = secretText(); return { id: secretText().slice(0, 12), secret, secretHash: await hash(secret) };
}

export function runRoom(a: RoomAdapter, games: Games): RoomHost {
  let state: RoomSnapshot | null | undefined, wake: number | null | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  /** 한 방의 일은 한 번에 하나씩 */
  const inLine = <T>(job: () => Promise<T>): Promise<T> => { const p = queue.then(job); queue = p.catch(() => {}); return p; };
  /** 연결마다 최근에 보낸 메시지 수. 방이 잠들면 잊어도 된다 */
  const sent = new Map<ConnId, { since: number; count: number }>();
  function flooding(conn: ConnId) {
    const now = a.now(), s = sent.get(conn), { messages, messagesMs } = policy.door;
    if (!s || now - s.since >= messagesMs) { sent.set(conn, { since: now, count: 1 }); return false; }
    return ++s.count > messages;
  }
  const drop = (list: { conn: ConnId }[]) => { for (const c of list) { a.setTag(c.conn, null); a.close(c.conn, 'busy'); } };
  const oldest = <T>(list: T[], keep: number) => list.slice(0, Math.max(0, list.length - keep));
  const ctx = () => ({ now: a.now(), random: a.random, games });

  async function loaded(): Promise<RoomSnapshot | null> {
    if (state === undefined) {
      const saved = await a.load(); const r = saved ? parseSnapshot(saved) : null; state = r && readable(r, games) ? r : null; // 옛 버전이 남긴 방은 없는 방으로 본다
      // 잠든 사이 끊긴 연결이 있을 수 있으니, 깨어나면 지금 살아 있는 연결로 다시 맞춘다
      if (state) state = step(state, { type: 'presence', online: onlineNow() }, ctx()).state;
    }
    return state;
  }
  const admitted = () => a.connections().flatMap(c => c.tag && !c.tag.held ? [{ conn: c.conn, member: c.tag.member }] : []);
  const onlineNow = () => [...new Set(admitted().map(c => c.member))];

  async function save(next: RoomSnapshot) {
    await a.commit(next); state = next;
    const at = nextWake(next); if (at !== wake) { await a.wakeAt(at); wake = at; }
  }
  function broadcast(r: RoomSnapshot) {
    const list = admitted(); if (!list.length) return;
    const screen = screensOf(r, games, a.random), now = a.now(), made = new Map<string, ReturnType<typeof screen>>();
    for (const { conn, member } of list) {
      if (!made.has(member)) made.set(member, screen(member));
      a.send(conn, { type: 'view', now, ...made.get(member)! });
    }
  }
  function perform(e: Effect, r: RoomSnapshot, from: ConnId | null, invite: { secret: string } | null) {
    switch (e.type) {
      case 'admit':
        a.setTag(e.conn, { member: e.member, held: false });
        drop(oldest(a.connections().filter(c => c.conn !== e.conn && c.tag?.member === e.member && !c.tag.held), policy.door.tabs - 1)); break;
      case 'hold':
        // 방장이 허용하는 것은 한 기기다. 같은 링크로 기다리는 연결은 하나만 남긴다
        drop(a.connections().filter(c => c.conn !== e.conn && c.tag?.member === e.member && c.tag.held));
        a.setTag(e.conn, { member: e.member, held: true }); a.send(e.conn, { type: 'waitingDevice' }); break;
      case 'refuse': a.send(e.conn, { type: 'error', code: e.code }); break;
      case 'reject': if (from) a.send(from, { type: 'error', code: e.code }); break;
      case 'kick': for (const c of a.connections()) if (c.tag?.member === e.member && !c.tag.held) { a.setTag(c.conn, null); a.close(c.conn, e.reason); } break;
      case 'releaseHeld': for (const c of a.connections()) if (c.tag?.member === e.member && c.tag.held) {
        if (e.allow) a.setTag(c.conn, { member: e.member, held: false }); else { a.setTag(c.conn, null); a.close(c.conn, 'denied'); }
      } break;
      case 'invited': if (from && invite) a.send(from, { type: 'invited', member: e.member, name: r.members.find(m => m.id === e.member)!.name, secret: invite.secret }); break;
      case 'destroy': break;
    }
  }
  async function run(input: RoomInput, from: ConnId | null = null, invite: { secret: string } | null = null) {
    const now = await loaded(); if (!now) return;
    const { state: next, effects } = step(now, input, ctx());
    if (effects.some(e => e.type === 'destroy')) {
      for (const c of a.connections()) a.close(c.conn, 'expired');
      await a.wakeAt(null); await a.destroy(); state = null; wake = null; a.changed?.(null); return;
    }
    await save(next); // 저장이 보내기보다 먼저. 순서가 바뀌면 화면에 보인 행동이 사라질 수 있다
    for (const e of effects) perform(e, next, from, invite);
    broadcast(next); a.changed?.(next);
  }

  return {
    exists: () => inLine(async () => (await loaded()) !== null),
    create: o => inLine(async () => {
      if (await loaded()) throw new Error('room exists');
      const host = await freshInvite();
      await save(createRoom({ roomId: o.roomId, hostName: o.name, host, game: o.game, settings: o.settings, size: o.size, levels: o.levels }, ctx()));
      return { member: host.id, secret: host.secret };
    }),
    onOpen: conn => inLine(async () => drop(oldest(a.connections().filter(c => !c.tag && c.conn !== conn), policy.door.waiting - 1))),
    onMessage: (conn, raw) => inLine(async () => {
      if (!a.connections().some(c => c.conn === conn)) return; // 이미 끊은 연결이 남긴 말
      if (flooding(conn)) { drop([{ conn }]); sent.delete(conn); if (await loaded()) await run({ type: 'presence', online: onlineNow() }); return; }
      const parsed = parseCommand(raw);
      if (!parsed.ok) { a.send(conn, { type: 'error', code: 'BAD_MESSAGE' }); return; }
      if (!await loaded()) { a.send(conn, { type: 'error', code: 'NO_ROOM' }); return; }
      const c: ClientCommand = parsed.value, tag = a.connections().find(x => x.conn === conn)?.tag ?? null;
      if (c.type === 'join') {
        if (tag) return;
        if (c.v !== PROTOCOL) { a.send(conn, { type: 'error', code: 'OLD_APP' }); return; }
        return run({ type: 'join', conn, member: c.member, secretHash: await hash(c.secret), deviceHash: await hash(c.device) }, conn);
      }
      if (!tag || tag.held) { a.send(conn, { type: 'error', code: 'NOT_JOINED' }); return; }
      const fresh = c.type === 'host' && (c.action.do === 'invite' || c.action.do === 'reissue') ? await freshInvite() : null;
      return run({ type: 'command', member: tag.member, command: c, fresh: fresh && { id: fresh.id, secretHash: fresh.secretHash } }, conn, fresh);
    }),
    onClose: conn => inLine(async () => {
      sent.delete(conn); a.setTag(conn, null); const r = await loaded(); if (!r) return;
      // 닫히는 연결의 이름표가 이미 사라진 환경도 있으니, 방이 아는 것과 지금 살아 있는 연결을 비교한다
      const online = onlineNow(); if (r.members.some(m => m.online !== online.includes(m.id))) await run({ type: 'presence', online });
    }),
    finish: (round, outcome) => inLine(() => run({ type: 'finish', round, outcome })),
    onWake: () => inLine(async () => { wake = null; await run({ type: 'wake' }); }),
  };
}
