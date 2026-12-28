import type { TaskRow } from "../api.ts";
import { Icon } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import type { BubbleKind } from "./bubbles.ts";

const columns: { title: string; has: TaskRow["status"][] }[] = [
  { title: "To do", has: ["proposed", "ready"] }, { title: "Building", has: ["building"] }, { title: "Checking", has: ["testing", "reviewing", "merging"] },
  { title: "Needs you", has: ["blocked"] }, { title: "Done", has: ["done", "cancelled"] },
];
const stage: Partial<Record<TaskRow["status"], string>> = { proposed: "Not approved yet", testing: "Running tests", reviewing: "In review", merging: "Combining", cancelled: "Dropped" };
const icon: Partial<Record<TaskRow["status"], BubbleKind>> = { building: "writing", testing: "running", reviewing: "reviewing", merging: "running", blocked: "waiting", done: "done" };

export function Board({ tasks, showDiff, asking = [] }: { tasks: TaskRow[]; showDiff: (t: TaskRow) => void; /** Tasks the owner has been asked to accept. */ asking?: (number | null)[] }) {
  const title = (key: string) => tasks.find((t) => t.key === key)?.title ?? key;
  const open = (t: TaskRow) => t.deps.filter((d) => tasks.find((x) => x.key === d)?.status !== "done");
  return (
    <section className="board frame" aria-label="Task board">{columns.map((c) => {
      const list = tasks.filter((t) => c.has.includes(t.status));
      return <div key={c.title} className={list.length ? "" : "none"}><h3>{c.title} <span>{list.length}</span></h3>{list.map((t) => (
        <details key={t.id} className={`quest is-${t.status}`}>
          <summary>
            <span className="pin" aria-hidden />
            <strong>{t.title}</strong>
            <small>{icon[t.status] && <Icon kind={icon[t.status]!} zoom={1.5} />}{t.worker && <Portrait name={t.worker} />}<span>{[asking.includes(t.id) ? "Waiting for you" : stage[t.status], t.worker, t.attempts ? `try ${t.attempts + 1}` : "", t.status === "ready" && open(t).length ? `after ${open(t).map(title).join(", ")}` : ""].filter(Boolean).join(" · ")}</span></small>
          </summary>
          <p>{t.description}</p><p><b>Done when:</b> {t.done_when}</p>
          {t.summary && <p><b>Result:</b> {t.summary}</p>}
          {t.test_changes && <p className="warn"><b>Existing tests changed:</b> {t.test_changes}</p>}
          {["building", "testing", "reviewing", "merging", "blocked"].includes(t.status) && <button onClick={() => showDiff(t)}>View committed changes</button>}
        </details>
      ))}</div>;
    })}</section>
  );
}
