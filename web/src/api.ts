import type { AgentState, ApprovalRow, EventRow, FloorRow, GoalRow, TaskRow, UsageState } from "../../server/core/types.ts";

export type { AgentState, ApprovalRow, EventRow, GoalRow, TaskRow, UsageState };
export type State =
  | { floor: null; sandboxed: boolean; problem: string }
  | {
      floor: FloorRow; sandboxed: boolean; problem: string; goal: GoalRow | null; finishedTasks: number;
      tasks: TaskRow[]; approvals: ApprovalRow[]; agents: AgentState[]; usage: UsageState; events: EventRow[];
    };
export type OpenState = Exclude<State, { floor: null }>;

async function read(res: Response) {
  const body = await res.json().catch(() => ({ error: "The app did not answer. Is it still running in your terminal?" }));
  if (!res.ok) throw new Error(body.error ?? "Something went wrong");
  return body;
}
export const post = (path: string, body: unknown = {}) =>
  fetch(`/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(read);
export const getDiff = (path: string): Promise<string> => fetch(`/api/${path}`).then(read).then((b) => b.diff);

export function listen(onState: (s: State) => void, onLink: (up: boolean) => void): () => void {
  const source = new EventSource("/api/stream");
  source.onmessage = (e) => { onLink(true); onState(JSON.parse(e.data)); };
  source.onerror = () => onLink(false);
  return () => source.close();
}
