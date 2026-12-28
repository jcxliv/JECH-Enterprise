import type { Advice, StaffView, AgentState, ApprovalRow, EventRow, FloorRow, GoalRow, MissionRow, Mode, TaskRow, UsageState } from "../../server/core/types.ts";
import type { Progress } from "../../server/game/types.ts";

export type { Advice, StaffView, AgentState, ApprovalRow, EventRow, FloorRow, GoalRow, MissionRow, Mode, Progress, TaskRow, UsageState };
export type Mission = MissionRow & { milestones: { id: number; text: string; status: GoalRow["status"]; done: number; skipped: number; total: number }[] };
export interface PastFloor { id: number; name: string; repo: string; level: number; merged: number }
export type State =
  | { floor: null; sandboxed: boolean; problem: string; past: PastFloor[] }
  | {
      floor: FloorRow; sandboxed: boolean; problem: string; goal: GoalRow | null; mission: Mission | null; lastMission: MissionRow | null; progress: Progress; finishedTasks: number;
      tasks: TaskRow[]; approvals: ApprovalRow[]; agents: AgentState[]; usage: UsageState; events: EventRow[]; staff: StaffView[]; advice: Advice[]; /** Morgan is writing a project brief. */ drafting: boolean; /** Everyone ever hired. Names are not reused. */ usedNames: string[]; floors: { id: number; name: string }[];
    };
export type OpenState = Exclude<State, { floor: null }>;

async function read(res: Response) {
  const body = await res.json().catch(() => ({ error: "The app did not answer. Is it still running in your terminal?" }));
  if (!res.ok) throw new Error(body.error ?? "Something went wrong");
  return body;
}
export const post = (path: string, body: unknown = {}) =>
  fetch(`/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(read);
export const get = <T,>(path: string): Promise<T> => fetch(`/api/${path}`).then(read);
export const getDiff = (path: string): Promise<string> => fetch(`/api/${path}`).then(read).then((b) => b.diff);

export function listen(onState: (s: State) => void, onLink: (up: boolean) => void): () => void {
  const source = new EventSource("/api/stream");
  source.onmessage = (e) => { onLink(true); onState(JSON.parse(e.data)); };
  source.onerror = () => onLink(false);
  return () => source.close();
}
