// 앱으로 켰을 때만 있는 것: 이 폰을 서버로 여는 다리. 웹 페이지로 열면 없다.
import type { Phone } from '../host/index.ts';

interface Native { open(room: string): boolean; addresses(): string; send(id: number, text: string, fast: boolean): void; close(id: number): void; stop(): void; share(text: string): void }
const native = (globalThis as { PhoneServer?: Native }).PhoneServer;
export const inApp = native !== undefined;
type On = Parameters<Phone['open']>[1];
let on: On | null = null;
if (native) (globalThis as { __phone?: unknown }).__phone = (kind: 'up' | 'text' | 'down', id: number, text: string | null) => { if (kind === 'text') on?.text(id, text!); else on?.[kind](id); };
export const phone: Phone | null = native ? {
  open: (room, events) => { on = events; native.open(room); }, send: (id, text, fast) => native.send(id, text, fast), close: id => native.close(id), stop: () => { on = null; native.stop(); },
} : null;
/** 친구가 찍을 주소. 와이파이가 없으면 null */
export const address = (): string | null => { try { return (JSON.parse(native!.addresses()) as string[])[0] ?? null; } catch { return null; } };
export const shareText = (text: string) => native!.share(text);
