import { useCallback, useState } from "react";

/** Runs an action, keeping its busy state and any error next to the button. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await work(); return true; } catch (err) { setError(err instanceof Error ? err.message : String(err)); return false; } finally { setBusy(false); }
  }, []);
  return { busy, run, problem: error ? <p className="error" role="alert">{error}</p> : null };
}
