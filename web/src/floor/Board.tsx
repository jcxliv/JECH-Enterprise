import type { OpenState, TaskRow } from "../api.ts";
import { jobsOf } from "../building/kind.tsx";
import { Icon } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { names } from "../project/words.ts";
import { crewOf, withJob } from "../team/who.ts";
import type { BubbleKind } from "./bubbles.ts";
import { after, holdup } from "./turns.ts";

const columns: { title: string; has: TaskRow["status"][] }[] = [
  { title: "To do", has: ["proposed", "ready"] }, { title: "Building", has: ["building"] }, { title: "Checking", has: ["testing", "reviewing", "merging"] },
  { title: "Needs you", has: ["blocked"] }, { title: "Done", has: ["done", "cancelled"] },
];
const stage: Partial<Record<TaskRow["status"], string>> = { proposed: "Not approved yet", testing: "Running tests", reviewing: "In review", merging: "Combining", cancelled: "Dropped" };
/** What checking means depends on the floor: tests, an editor, or someone who opens every source. */
const stageOf = (s: OpenState, status: TaskRow["status"]) => (status === "testing" && s.floor.checks !== "tests" ? s.floor.checks === "sources" ? "Checking the source list" : "Checking" : status === "reviewing" && s.floor.checks === "sources" ? "Opening every source" : stage[status]);
const icon: Partial<Record<TaskRow["status"], BubbleKind>> = { building: "writing", testing: "running", reviewing: "reviewing", merging: "running", blocked: "waiting", done: "done" };

/** Who a task is with, or who it is meant for before anyone starts. */
function whoFor(s: OpenState, t: TaskRow): { name: string; says: string } | null {
  if (t.worker && !(t.status === "ready" && t.assignee)) return { name: t.worker, says: withJob(s, t.worker) };
  if (!t.assignee) return null;
  const here = s.agents.some((a) => a.name === t.assignee) || t.status === "proposed";
  return here ? { name: t.assignee, says: `for ${withJob(s, t.assignee)}` } : { name: t.assignee, says: `${t.assignee} is away, so ${crewOf(s).either} will take it` };
}

export function Board({ s, tasks, showDiff, asking = [] }: { s: OpenState; tasks: TaskRow[]; showDiff: (t: TaskRow) => void; /** Tasks the owner has been asked to accept. */ asking?: (number | null)[] }) {
  return (
    <section className="board frame" aria-label="Task board">{columns.map((c) => {
      const list = tasks.filter((t) => c.has.includes(t.status));
      return <div key={c.title} className={list.length ? "" : "none"}><h3>{c.title === "Building" ? jobsOf(s.floor.kind).building : c.title} <span>{list.length}</span></h3>{list.map((t) => {
        const who = whoFor(s, t), wait = holdup(s, t), first = after(t, tasks), looked = s.advice.filter((a) => a.trigger === "scout" && a.task_id === t.id && a.status === "done");
        const kind = wait === "waiting for a turn" ? "turn" : icon[t.status];
        return (
          <details key={t.id} className={`quest is-${t.status}`}>
            <summary>
              <span className="pin" aria-hidden />
              <strong>{t.title}</strong>
              <small>{kind && <Icon kind={kind} zoom={1.5} />}{who && <Portrait name={who.name} />}<span>{[asking.includes(t.id) ? "Waiting for you" : wait && t.status !== "ready" ? "" : stageOf(s, t.status), who?.says, wait, t.attempts ? `try ${t.attempts + 1}` : "", t.status === "ready" && first.length ? `after ${first.join(", ")}` : ""].filter(Boolean).join(" · ")}</span></small>
            </summary>
            <p>{t.description}</p><p><b>Done when:</b> {t.done_when}</p>
            {t.check_with.length > 0 && <p><b>Also checked by:</b> {names(t.check_with.map((n) => withJob(s, n)))}, before {crewOf(s).reviewer}'s review.</p>}
            {looked.map((a) => <p key={a.id}><b>{s.staff.find((e) => e.id === a.employee_id)?.name ?? "An investigator"} looked into this:</b> {a.summary}</p>)}
            {t.summary && <p><b>Result:</b> {t.summary}</p>}
            {t.test_changes && <p className="warn"><b>Existing tests changed:</b> {t.test_changes}</p>}
            {["building", "testing", "reviewing", "merging", "blocked"].includes(t.status) && <button onClick={() => showDiff(t)}>View committed changes</button>}
          </details>
        );
      })}</div>;
    })}</section>
  );
}
