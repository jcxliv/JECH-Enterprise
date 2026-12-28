import type { FormEvent, ReactNode } from "react";
import { post, type LobbyState, type Mode } from "../api.ts";
import { kindOf, projectsOf } from "../building/kind.tsx";
import { at, go } from "../place.ts";
import { useAction } from "../ui/useAction.tsx";
import { forget, leave, useForm } from "../ui/useDraft.ts";
import { Commands, complete, ExistingFields, settled, type Found } from "./Existing.tsx";
import { AsksField, chosen, Hires, jobsFor, KindField, ModelField, usualMode, type Picked } from "./fields.tsx";
import { NewPlace, useLook, type Parent } from "./Folders.tsx";

/** What every way of opening a floor asks, mostly under "More choices". */
interface Common extends Picked { /** Missing until the owner types one, so a suggestion can show. */ name?: string; kind: string; note: string; firstGoal: string; asks?: Mode; model: string }
const common: Common = { names: {}, without: [], kind: "", note: "", firstGoal: "", model: "sonnet" };

function useOpening<T extends Common>(s: LobbyState, key: string, start: T) {
  const [f, set] = useForm<T>(`open:${key}`, start), action = useAction();
  const send = (e: FormEvent, kind: string, body: object) => {
    e.preventDefault();
    void action.run(async () => {
      const { floor, note } = await post("floors", { name: f.name?.trim() ?? "", kind, note: f.note, firstGoal: f.firstGoal, asks: f.asks ?? usualMode(s), model: f.model, hires: chosen(s, jobsFor(kind), f), ...body });
      // Whatever could not be done is told on the new floor.
      if (note) leave(`note:${floor}`, note);
      forget(`open:${key}`, "open:way");
      go(at(floor).home);
    });
  };
  return { f, set: set as (change: Partial<T & Common>) => void, send, ...action };
}

function Extras({ s, f, set, kind, children }: { s: LobbyState; f: Common; set: (change: Partial<Common>) => void; kind: string; children?: ReactNode }) {
  return (
    <details className="op-more"><summary>More choices <small>Team, first goal and model. The usual ones are filled in.</small></summary>
      {children}
      <Hires s={s} jobs={jobsFor(kind)} picked={f} set={set} title="Besides the core team of four" foot="They stay for good and only work when needed. Hiring costs nothing by itself." />
      <label><span>First goal <em>optional</em></span><textarea rows={2} maxLength={4000} value={f.firstGoal} onChange={(e) => set({ firstGoal: e.target.value })} placeholder={kind === "research" ? "Which heat pump fits a house from 1970, and what does it cost?" : "Something small that you can open and try"} /><small>The team starts planning it right away. You can also give it later.</small></label>
      <AsksField mode={f.asks ?? usualMode(s)} set={(asks) => set({ asks })} />
      <ModelField model={f.model} set={(model) => set({ model })} />
    </details>
  );
}
const Send = ({ busy, off, label, close, problem }: { busy: boolean; off?: boolean; label: string; close: () => void; problem: ReactNode }) => (
  <>{problem}<div className="buttons"><button className="main" disabled={busy || off}>{busy ? "Setting it up…" : label}</button><button type="button" className="quiet" onClick={close}>Not now</button></div></>
);

export function NewProject({ s, close }: { s: LobbyState; close: () => void }) {
  const { f, set, send, busy, problem } = useOpening(s, "new", { ...common, name: "", idea: "", parent: null as Parent | null });
  return (
    <form onSubmit={(e) => send(e, f.kind, { mode: "new", idea: f.idea, parent: f.parent?.path ?? "" })}>
      <label>Name<input required autoFocus maxLength={40} value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Recipe app" autoComplete="off" /></label>
      <KindField group="project" kind={f.kind} note={f.note} set={set} />
      <label><span>Your idea, in your own words <em>optional</em></span><textarea rows={4} maxLength={4000} value={f.idea} onChange={(e) => set({ idea: e.target.value })} placeholder="All our family recipes in one place, easy to read from a phone in the kitchen." /><small>The manager writes a short project brief from it, and you correct that.</small></label>
      <NewPlace name={f.name!} usual={s.projectsFolder} parent={f.parent} set={(parent) => set({ parent })} />
      <Extras s={s} f={f} set={set} kind={f.kind} />
      <Send busy={busy} label="Create it and open the floor" close={close} problem={problem} />
    </form>
  );
}

export function ExistingProject({ s, close, department }: { s: LobbyState; close: () => void; department: (of: number) => void }) {
  const { f, set, send, busy, problem } = useOpening(s, "existing", { ...common, found: {} as Found });
  const { look, error } = useLook(f.found.path ?? ""), x = settled(f.found, look);
  // A name belongs to its folder.
  const change = (c: Found) => set({ ...(c.path ? { name: undefined } : {}), found: { ...f.found, ...c } });
  return (
    <form onSubmit={(e) => send(e, x.kind, { mode: "existing", path: f.found.path, ...x })}>
      <ExistingFields id="open" f={f.found} set={change} look={look} error={error} department={department}>{look && <>
        <label>Floor name<input required maxLength={40} value={f.name ?? look.name.slice(0, 40)} onChange={(e) => set({ name: e.target.value })} autoComplete="off" /></label>
        <Extras s={s} f={f} set={set} kind={x.kind}><Commands f={f.found} look={look} set={change} /></Extras>
        {look.git !== "ready" && !x.initGit && <p className="warn">Agree to the history above, and the floor can open.</p>}
        <Send busy={busy} off={!complete(f.found, look)} label="Open the floor" close={close} problem={problem} />
      </>}</ExistingFields>
    </form>
  );
}

const short: Record<string, string> = { testing: "testing", upkeep: "upkeep", docs: "docs" };
/** A name that says whose department it is. */
export const departmentName = (project: string, kind: string) => (kind ? `${project} ${short[kind] ?? kindOf(kind).name.toLowerCase()}`.slice(0, 40) : "");

export function Department({ s, of: first, close }: { s: LobbyState; of?: number; close: () => void }) {
  const projects = projectsOf(s.building), { f, set, send, busy, problem } = useOpening(s, "department", { ...common, of: 0 });
  // Whichever floor was meant, its project is what counts.
  const meant = s.building.find((x) => x.id === (f.of || first)), base = projects.find((x) => x.repo === meant?.repo) ?? projects[0]!;
  const back = s.past.find((x) => x.repo === base.repo && x.kind === f.kind), taken = s.building.filter((x) => x.repo === base.repo && x !== base), name = f.name ?? back?.name ?? departmentName(base.name, f.kind);
  return (
    <form onSubmit={(e) => send(e, f.kind, { mode: "department", of: base.id, name })}>
      <label>Which project?<select autoFocus value={base.id} onChange={(e) => set({ of: Number(e.target.value), name: undefined })}>{projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        {taken.length > 0 && <small>It already has {taken.map((x) => x.name).join(", ")}.</small>}</label>
      <KindField group="department" kind={f.kind} note={f.note} set={(c) => set({ ...c, name: undefined })} />
      {f.kind && <label>Name<input required maxLength={40} value={name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" /></label>}
      {back && <p className="op-fact"><b>Welcome back.</b> {back.name} was here before. Its history, level and people come back with it.</p>}
      <p className="op-fact">It gets its own floor and team, and works on the same files as {base.name}. Both can work at the same time: their changes are combined and checked before anything is merged.</p>
      <Extras s={s} f={f} set={set} kind={f.kind} />
      <Send busy={busy} label="Open the department" close={close} problem={problem} />
    </form>
  );
}
