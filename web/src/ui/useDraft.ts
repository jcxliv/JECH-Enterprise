import { useCallback, useRef, useState } from "react";

const drafts = new Map<string, unknown>();
/** Like useState, but what the owner was typing is still there after a look at another floor. Lasts until the page closes. */
export function useDraft<T>(key: string, start: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => (drafts.has(key) ? drafts.get(key) as T : start));
  const set = useCallback((next: T) => { drafts.set(key, next); setValue(next); }, [key]);
  return [value, set];
}
/** A form's answers as one draft, changed a few at a time. */
export function useForm<T extends object>(key: string, start: T): [T, (change: Partial<T>) => void] {
  const [value, set] = useDraft(key, start), now = useRef(value);
  now.current = value;
  return [value, (change) => { now.current = { ...now.current, ...change }; set(now.current); }];
}
/** Leave something for a page that is about to open. */
export function leave(key: string, value: unknown): void { drafts.set(key, value); }
export function forget(...keys: string[]): void { for (const k of keys) drafts.delete(k); }
