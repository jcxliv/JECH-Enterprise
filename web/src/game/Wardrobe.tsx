import { useEffect, useRef, useState } from "react";
import { colors, defaultLook, extras, hairColors, hairs, outfits, setLook, skins, useLook, type Choice, type Look } from "./looks.ts";
import { Portrait } from "./Portrait.tsx";
import { at, go } from "../place.ts";

let wanted: string | null = null;
/** Open the wardrobe for one person, from anywhere. */
export function dress(floor: number, name: string): void { wanted = name; go(at(floor).trophies); }

export function Wardrobe({ agents }: { agents: { name: string; level: number }[] }) {
  const [chosen, setName] = useState(wanted ?? agents[0]!.name), box = useRef<HTMLElement>(null);
  useEffect(() => { if (wanted) { box.current?.scrollIntoView(); box.current?.querySelector<HTMLElement>("[aria-pressed=true]")?.focus({ preventScroll: true }); } wanted = null; }, []);
  // A contractor may leave while the wardrobe is open.
  const { name, level } = agents.find((a) => a.name === chosen) ?? agents[0]!, look = useLook(name);
  const wear = (change: Partial<Look>) => setLook(name, { ...look, ...change });
  const styles = (label: string, part: "hair" | "outfit" | "extra", list: Choice[]) => (
    <fieldset><legend>{label}</legend><div className="choices">{list.map((c) => {
      const locked = c.level > level && look[part] !== c.id;
      return <button key={c.id} className="choice" disabled={locked} aria-pressed={look[part] === c.id} title={locked ? `${c.name}: ${name} needs level ${c.level}` : c.name} aria-label={locked ? `${c.name}, needs level ${c.level}` : c.name} onClick={() => wear({ [part]: c.id })}>
        <Portrait name={name} look={{ ...look, [part]: c.id }} full={part === "outfit"} />{locked && <span className="lock">Lv {c.level}</span>}
      </button>;
    })}</div></fieldset>
  );
  const swatches = (label: string, part: "hairColor" | "skin" | "color", list: string[]) => (
    <fieldset><legend>{label}</legend><div className="swatches">{list.map((c, i) => <button key={c} style={{ background: c }} aria-pressed={look[part] === c} aria-label={`${label} ${i + 1}`} onClick={() => wear({ [part]: c })} />)}</div></fieldset>
  );
  return (
    <section className="frame wardrobe" aria-labelledby="wardrobe" ref={box}>
      <h2 id="wardrobe">Wardrobe</h2>
      <p>How the team looks on this floor. Just for fun, and saved in this browser.</p>
      <div className="who-tabs">{agents.map((a) => <button key={a.name} aria-pressed={a.name === name} onClick={() => setName(a.name)}><Portrait name={a.name} />{a.name}</button>)}</div>
      <div className="fitting">
        <div className="mirror"><Portrait name={name} full /><button className="quiet" onClick={() => setLook(name, null)} disabled={look === defaultLook(name)}>Back to usual look</button></div>
        <div className="racks">
          {styles("Hair", "hair", hairs)}
          {swatches("Hair color", "hairColor", hairColors)}
          {styles("Clothes", "outfit", outfits)}
          {swatches("Clothes color", "color", colors)}
          {styles("Accessory", "extra", extras)}
          {swatches("Skin", "skin", skins)}
        </div>
      </div>
    </section>
  );
}
