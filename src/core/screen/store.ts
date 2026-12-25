// 이 브라우저에 남겨 두는 것. 저장이 막힌 브라우저에서도 그 창이 열려 있는 동안은 동작한다.
const memory = new Map<string, string>(); let shelf = '';
/** 저장할 때 붙이는 앞부분. 앱이 시작할 때 한 번 정한다 */
export const useShelf = (name: string) => { shelf = name; };
export const store = {
  get(key: string): string | null { try { return localStorage.getItem(shelf + key) ?? memory.get(key) ?? null; } catch { return memory.get(key) ?? null; } },
  set(key: string, v: string | null) { if (v === null) memory.delete(key); else memory.set(key, v); try { if (v === null) localStorage.removeItem(shelf + key); else localStorage.setItem(shelf + key, v); } catch { /* 메모리에만 둔다 */ } },
  /** 브라우저를 껐다 켜도 남는지 */
  kept(key: string): boolean { try { return localStorage.getItem(shelf + key) !== null; } catch { return false; } },
  json<T>(key: string): T | null { try { return JSON.parse(this.get(key) ?? 'null') as T | null; } catch { return null; } },
};
