import { useCallback, useState } from "react";

const drafts = new Map<string, unknown>();
/** Like useState, but what the owner was typing is still there after a look at another floor. Lasts until the page closes. */
export function useDraft<T>(key: string, start: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => (drafts.has(key) ? drafts.get(key) as T : start));
  const set = useCallback((next: T) => { drafts.set(key, next); setValue(next); }, [key]);
  return [value, set];
}
export function forget(...keys: string[]): void { for (const k of keys) drafts.delete(k); }
