import type { OpenState, TaskRow } from "../api.ts";
import { Icon } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { names } from "../project/words.ts";
import { withJob } from "../team/who.ts";
import type { BubbleKind } from "./bubbles.ts";

const columns: { title: string; has: TaskRow["status"][] }[] = [
  { title: "To do", has: ["proposed", "ready"] }, { title: "Building", has: ["building"] }, { title: "Checking", has: ["testing", "reviewing", "merging"] },
  { title: "Needs you", has: ["blocked"] }, { title: "Done", has: ["done", "cancelled"] },
];
const stage: Partial<Record<TaskRow["status"], string>> = { proposed: "Not approved yet", testing: "Running tests", reviewing: "In review", merging: "Combining", cancelled: "Dropped" };
const icon: Partial<Record<TaskRow["status"], BubbleKind>> = { building: "writing", testing: "running", reviewing: "reviewing", merging: "running", blocked: "waiting", done: "done" };

/** Who a task is with, or who it is meant for before anyone starts. */
function whoFor(s: OpenState, t: TaskRow): { name: string; says: string } | null {
  if (t.worker && !(t.status === "ready" && t.assignee)) return { name: t.worker, says: withJob(s, t.worker) };
  if (!t.assignee) return null;
  const here = s.agents.some((a) => a.name === t.assignee) || t.status === "proposed";
  return here ? { name: t.assignee, says: `for ${withJob(s, t.assignee)}` } : { name: t.assignee, says: `${t.assignee} is away, so Robin or Sam will take it` };
}

export function Board({ s, tasks, showDiff, asking = [] }: { s: OpenState; tasks: TaskRow[]; showDiff: (t: TaskRow) => void; /** Tasks the owner has been asked to accept. */ asking?: (number | null)[] }) {
  const title = (key: string) => tasks.find((t) => t.key === key)?.title ?? key;
  const open = (t: TaskRow) => t.deps.filter((d) => tasks.find((x) => x.key === d)?.status !== "done");
  return (
    <section className="board frame" aria-label="Task board">{columns.map((c) => {
      const list = tasks.filter((t) => c.has.includes(t.status));
      return <div key={c.title} className={list.length ? "" : "none"}><h3>{c.title} <span>{list.length}</span></h3>{list.map((t) => { const who = whoFor(s, t); return (
        <details key={t.id} className={`quest is-${t.status}`}>
          <summary>
            <span className="pin" aria-hidden />
            <strong>{t.title}</strong>
            <small>{icon[t.status] && <Icon kind={icon[t.status]!} zoom={1.5} />}{who && <Portrait name={who.name} />}<span>{[asking.includes(t.id) ? "Waiting for you" : stage[t.status], who?.says, t.attempts ? `try ${t.attempts + 1}` : "", t.status === "ready" && open(t).length ? `after ${open(t).map(title).join(", ")}` : ""].filter(Boolean).join(" · ")}</span></small>
          </summary>
          <p>{t.description}</p><p><b>Done when:</b> {t.done_when}</p>
          {t.check_with.length > 0 && <p><b>Also checked by:</b> {names(t.check_with.map((n) => withJob(s, n)))}, before Quinn's review.</p>}
          {t.summary && <p><b>Result:</b> {t.summary}</p>}
          {t.test_changes && <p className="warn"><b>Existing tests changed:</b> {t.test_changes}</p>}
          {["building", "testing", "reviewing", "merging", "blocked"].includes(t.status) && <button onClick={() => showDiff(t)}>View committed changes</button>}
        </details>
      ); })}</div>;
    })}</section>
  );
}
