import type { TaskRow } from "../api.ts";

const columns: { title: string; has: TaskRow["status"][] }[] = [
  { title: "To do", has: ["proposed", "ready"] }, { title: "Building", has: ["building"] }, { title: "Checking", has: ["testing", "reviewing", "merging"] },
  { title: "Needs you", has: ["blocked"] }, { title: "Done", has: ["done", "cancelled"] },
];
const stage: Partial<Record<TaskRow["status"], string>> = { proposed: "Not approved yet", testing: "Running tests", reviewing: "In review", merging: "Combining", cancelled: "Dropped" };
export function Board({ tasks, showDiff }: { tasks: TaskRow[]; showDiff: (t: TaskRow) => void }) {
  const title = (key: string) => tasks.find((t) => t.key === key)?.title ?? key;
  const open = (t: TaskRow) => t.deps.filter((d) => tasks.find((x) => x.key === d)?.status !== "done");
  return (
    <section className="board" aria-label="Task board">{columns.map((c) => {
      const list = tasks.filter((t) => c.has.includes(t.status));
      return <div key={c.title}><h3>{c.title} <span>{list.length}</span></h3>{list.map((t) => (
        <details key={t.id} className={`task is-${t.status}`}>
          <summary>{t.title}<small>{[stage[t.status], t.worker, t.attempts ? `try ${t.attempts + 1}` : "", t.status === "ready" && open(t).length ? `after ${open(t).map(title).join(", ")}` : ""].filter(Boolean).join(" · ")}</small></summary>
          <p>{t.description}</p><p><b>Done when:</b> {t.done_when}</p>
          {t.summary && <p><b>Result:</b> {t.summary}</p>}
          {t.test_changes && <p className="warn"><b>Existing tests changed:</b> {t.test_changes}</p>}
          {["building", "testing", "reviewing", "merging", "blocked"].includes(t.status) && <button onClick={() => showDiff(t)}>View committed changes</button>}
        </details>
      ))}</div>;
    })}</section>
  );
}
