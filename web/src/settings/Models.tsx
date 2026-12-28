import { Told, useSetting, type Here } from "./Field.tsx";
import { inWords, settings, type Setting } from "./value.ts";
import { settingsAt } from "../place.ts";

const model = (key: string) => settings.find((s) => s.key === `model.${key}`), effort = (key: string) => settings.find((s) => s.key === `effort.${key}`);
/** Models and effort belong together, so they share one table with a row for each job. */
export const inTable = (x: Setting) => x.section === "Models" || x.section === "Effort";
export const TABLE = "Models and effort";

export function Models({ list, ...h }: { list: Setting[] } & Here) {
  const roles = [...new Set(list.map((x) => x.key.split(".")[1]!))].filter((r) => !(h.floor && model(r)?.companyOnly)), left = list.some((x) => h.floor && x.companyOnly);
  return (
    <>
      <dl className="explain"><dt>Model</dt><dd>{settings.find((s) => s.section === "Models")!.help}</dd><dt>Effort</dt><dd>{settings.find((s) => s.section === "Effort")!.help}</dd></dl>
      <table className="models">
        <thead><tr><th scope="col">Who</th><th scope="col">Model</th><th scope="col">Effort</th></tr></thead>
        <tbody>{roles.map((r) => <tr key={r}><th scope="row">{(model(r) ?? effort(r))!.label}</th>{[model(r), effort(r)].map((x, i) => <td key={i} data-of={i ? "Effort" : "Model"}>{x && <Cell x={x} {...h} />}</td>)}</tr>)}</tbody>
      </table>
      {left && <p className="origin">Valerie works for the whole company, so her model is <a href={settingsAt(0, "model.chief")}>set there</a>.</p>}
    </>
  );
}

function Cell({ x, ...h }: { x: Setting } & Here) {
  const b = useSetting(h, x), differ = h.floor ? [] : h.s.building.flatMap((f) => { const v = h.others?.get(f.id)?.[x.key]; return v === undefined ? [] : [{ f, v }]; });
  return (
    <div className={`cell${b.changed ? " is-changed" : ""}`} id={`set-${x.key}`}>
      <select aria-label={`${x.section === "Models" ? "Model" : "Effort"} for ${x.label}`} value={String(b.value)} onChange={(e) => b.set(e.target.value)}>
        {x.options!.map((o) => <option key={o.value} value={o.value}>{o.label}{o.help ? `, ${o.help.toLowerCase()}` : ""}{o.value === x.default ? " (default)" : ""}</option>)}
      </select>
      {b.changed && <button className="pr-link" onClick={b.reset}>{h.floor ? "Follow the company" : "Back to the default"}</button>}
      {differ.map(({ f, v }) => <small key={f.id}>{f.name}: <a href={settingsAt(f.id, x.key)}>{inWords(x, v)}</a></small>)}
      <Told saved={b.saved} error={b.error} />
    </div>
  );
}
