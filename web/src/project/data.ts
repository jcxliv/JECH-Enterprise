import { useCallback, useEffect, useRef, useState } from "react";
import { get } from "../api.ts";

/** Loads from the app, and again soon after anything on the floor changes. */
export function useFresh<T>(path: string, floor: number, beat: unknown, waitMs = 2000) {
  const [state, setState] = useState<{ path: string; data: T | null; error: string }>({ path, data: null, error: "" });
  const last = useRef(0), turn = useRef(0);
  const load = useCallback(async () => {
    const mine = ++turn.current;
    last.current = Date.now();
    const answer = await get<T>(path, floor).then((data) => ({ path, data, error: "" }), (err: Error) => ({ path, data: null, error: err.message }));
    // A slow answer must not replace a newer one, and a failed refresh keeps what was there.
    if (mine === turn.current) setState((old) => (answer.data === null && old.path === path ? { ...old, error: answer.error } : answer));
  }, [path, floor]);
  useEffect(() => { last.current = 0; }, [path]);
  useEffect(() => { const t = setTimeout(load, Math.max(0, last.current + waitMs - Date.now())); return () => clearTimeout(t); }, [beat, load, waitMs]);
  useEffect(() => { addEventListener("focus", load); return () => removeEventListener("focus", load); }, [load]);
  return { data: state.path === path ? state.data : null, error: state.error, load, set: (data: T) => { turn.current++; setState({ path, data, error: "" }); } };
}

export function useWide(query = "(min-width: 900px)"): boolean {
  const [wide, setWide] = useState(() => matchMedia(query).matches);
  useEffect(() => { const m = matchMedia(query), go = () => setWide(m.matches); go(); m.addEventListener("change", go); return () => m.removeEventListener("change", go); }, [query]);
  return wide;
}
