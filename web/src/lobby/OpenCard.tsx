import { useEffect } from "react";
import type { Mode } from "../api.ts";
import { kindOf } from "../building/kind.tsx";
import { complete, ExistingFields, settled, type Found } from "../open/Existing.tsx";
import { AsksField, chosen, Hires, KindField, usualMode, type Picked } from "../open/fields.tsx";
import { NewPlace, useLook, type Parent } from "../open/Folders.tsx";
import { useForm } from "../ui/useDraft.ts";
import { No, paper, type CardProps } from "./Suggestion.tsx";

interface Draft extends Picked { name: string; kind: string; note: string; parent: Parent | null; found: Found; text: string; mode: Mode }

/** A new floor that Valerie suggests, with everything filled in as far as she knows it. */
export function OpenCard({ s, o, answer, missing, busy, problem, tell, skip }: CardProps) {
  const plan = o.open!, { mode } = plan, department = mode === "department", base = department ? s.building.find((x) => x.id === plan.of) : undefined;
  const [d, set] = useForm<Draft>(`offer:${o.id}`, { name: plan.name, kind: plan.kind, note: plan.note, parent: null, found: plan.path ? { path: plan.path } : {}, text: o.work?.text ?? "", mode: o.work?.mode ?? usualMode(s), names: {}, without: [] });
  const { look, error } = useLook(mode === "existing" ? d.found.path ?? "" : "");
  // She knows the folder she suggested. For one the owner picks, what is in it says more.
  const kind = mode === "existing" ? d.found.kind ?? (d.found.path === plan.path ? d.kind : look?.kind || d.kind) : d.kind, found = { ...d.found, kind }, x = settled(found, look);
  // The floor may be there already, when something after opening it did not work.
  const there = o.floorId > 0;
  const lacks = there ? "" : !d.name.trim() ? "Give the floor a name." : department && !base ? "That project is closed. Open it again first." : mode !== "existing" ? "" : !d.found.path ? "Choose the project's folder on the card first." : !complete(found, look) ? look?.git !== "ready" && !x.initGit ? "Agree to keep a history of the folder first." : "Look at the folder on the card again. Something is still missing." : "";
  const yes = () => lacks ? missing(lacks) : answer({ ok: true, name: d.name, kind, note: mode === "existing" ? x.note || d.note : d.note, parent: d.parent?.path ?? "", ...(mode === "existing" ? { ...x, path: d.found.path } : {}), text: d.text, mode: d.mode, hires: chosen(s, o.hires, d, skip) });
  useEffect(() => tell({ yes, night: null }));
  const title = department ? "A new department" : mode === "existing" ? "A floor for your project" : "A new floor";
  return (
    <article className="lb-offer card" style={paper(o.floorId)} aria-label={`Suggestion: ${plan.name}`}>
      <header><span className="on">{there ? o.floor : d.name.trim() || plan.name}</span><h3>{there ? "Almost ready" : title}</h3></header>
      {there ? <p><b>{o.floor} is open now,</b> but not everything worked. What is left is below. Change it if you like, and try again.</p> : <>
        {o.why && <p>{o.why}</p>}
        {plan.idea && <details><summary>What the team will be told</summary><p className="lb-idea">{plan.idea}</p></details>}
        <label>Name<input maxLength={40} value={d.name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" /></label>
        {mode === "new" && <><KindField group="project" kind={d.kind} note={d.note} set={set} /><NewPlace name={d.name} usual={s.projectsFolder} parent={d.parent} set={(parent) => set({ parent })} /></>}
        {department && <><KindField group="department" kind={d.kind} note={d.note} set={set} /><p className="op-fact">It gets its own team, and works on the same files as {base?.name ?? o.floor}.</p></>}
        {mode === "existing" && <ExistingFields id={`offer-${o.id}`} f={found} set={(c) => set({ found: { ...d.found, ...c } })} look={look} error={error} />}
      </>}
      <Hires s={s} jobs={o.hires} picked={d} set={set} skip={skip} title={there ? "Still to hire" : "Who joins the core team of four"} foot="They stay for good. Hiring costs nothing by itself." />
      <label><span>First goal <em>optional</em></span><textarea rows={Math.min(6, 2 + Math.floor(d.text.length / 46))} maxLength={4000} value={d.text} onChange={(e) => set({ text: e.target.value })} placeholder={kindOf(kind).checks === "sources" ? "The question to answer first" : "Something small that you can open and try"} /></label>
      {d.text.trim() && <AsksField mode={d.mode} set={(m) => set({ mode: m })} />}
      {problem}
      <div className="buttons"><button type="button" className="main" disabled={busy || !!lacks} onClick={yes}>{busy ? "Setting it up…" : there ? "Try again" : `Open ${d.name.trim() || "the floor"}`}</button><No busy={busy} answer={answer}>{there ? "Leave it at that" : undefined}</No></div>
    </article>
  );
}
