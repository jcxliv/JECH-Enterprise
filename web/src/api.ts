import type { Value } from "../../server/core/settings.ts";
import type { Advice, StaffView, AgentState, ApprovalRow, DeskRow, EventRow, FloorCard, FloorRow, GoalRow, MissionRow, Mode, NewWork, Offer, QueuedRow, TaskRow, UsageState } from "../../server/core/types.ts";
import type { Progress } from "../../server/game/types.ts";

export type { Advice, StaffView, AgentState, ApprovalRow, DeskRow, EventRow, FloorCard, FloorRow, GoalRow, MissionRow, Mode, NewWork, Offer, Progress, QueuedRow, TaskRow, UsageState, Value };
export type Mission = MissionRow & { milestones: { id: number; text: string; status: GoalRow["status"]; done: number; skipped: number; total: number }[] };
export interface PastFloor { id: number; name: string; repo: string; level: number; merged: number }
/** An approval from any floor, for the lobby. */
export type Need = ApprovalRow & { floorName: string };

/** What every page knows, wherever it looks. */
export interface Shared {
  sandboxed: boolean; building: FloorCard[]; usage: UsageState; office: { limit: number; busy: number; inLine: number };
  /** Everyone ever hired. Names are not reused. */
  usedNames: string[];
  /** Only what differs from the defaults. */
  settings: { company: Record<string, Value>; floor: Record<string, Value> };
}
export interface LobbyState extends Shared { floor: null; staff: StaffView[]; desk: DeskRow[]; chiefBusy: boolean; needs: Need[]; past: PastFloor[] }
export interface OpenState extends Shared {
  floor: FloorRow; problem: string; goal: GoalRow | null; mission: Mission | null; lastMission: MissionRow | null; progress: Progress; finishedTasks: number;
  tasks: TaskRow[]; approvals: ApprovalRow[]; agents: AgentState[]; events: EventRow[]; staff: StaffView[]; advice: Advice[];
  /** The manager is writing a project brief. */
  drafting: boolean;
  floors: { id: number; name: string }[]; queue: QueuedRow[];
}
export type State = LobbyState | OpenState;

async function read(res: Response) {
  const body = await res.json().catch(() => ({ error: "The app did not answer. Is it still running in your terminal?" }));
  if (!res.ok) throw new Error(body.error ?? "Something went wrong");
  return body;
}
/** Requests about one floor say which one, so nothing can land on the wrong floor while the owner moves around. */
const address = (path: string, floor?: number) => `/api/${path}${floor === undefined ? "" : `${path.includes("?") ? "&" : "?"}floor=${floor}`}`;
export const post = (path: string, body: unknown = {}, floor?: number) =>
  fetch(address(path, floor), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(read);
export const get = <T,>(path: string, floor: number): Promise<T> => fetch(address(path, floor)).then(read);
export const getDiff = (path: string, floor: number): Promise<string> => fetch(address(path, floor)).then(read).then((b) => b.diff);

/** Follow one floor, or the lobby with 0. */
export function listen(floor: number, onState: (s: State) => void, onLink: (up: boolean) => void): () => void {
  const source = new EventSource(address("stream", floor));
  source.onmessage = (e) => { onLink(true); onState(JSON.parse(e.data)); };
  source.onerror = () => onLink(false);
  return () => source.close();
}
