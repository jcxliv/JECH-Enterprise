import { useEffect, useRef, useState } from "react";
import { listen, type LobbyState, type Need, type OpenState } from "../api.ts";
import { ApprovalCard, headline, movedOn, useGone } from "../floor/Inbox.tsx";
import { paperOf } from "../floor/rooms.ts";
import { Icon } from "../game/Art.tsx";
import { Portrait } from "../game/Portrait.tsx";
import { play } from "../game/sound.ts";
import { at } from "../place.ts";
import { firstLine } from "../project/words.ts";
import { Diff } from "../ui/Diff.tsx";

/** What it is about, for a card that is still folded. */
function gist(a: Need): string {
  const p = a.payload;
  if (a.kind === "merge") return p.mission ? firstLine(p.report ?? "", 90) : `Finished, ${{ tests: "tested and reviewed", review: "reviewed, but not tested", sources: "with every source checked" }[(p.checked ?? "tests") as "tests"]}. You decide whether it goes in.`;
  if (a.kind === "brief") return "Correct it and approve it.";
  if (a.kind === "quick" || a.kind === "handover") return firstLine(p.text ?? "", 90);
  if (a.kind === "task") return firstLine(p.summary ?? "", 90);
  return firstLine(String((p.tool === "Bash" ? p.input.command : "") || p.summary || p.found || p.question || p.why || p.reason || ""), 90);
}
function thanks(a: Need, ok: boolean, text: string): string {
  const on = a.floorName;
  if (a.kind === "handover") return ok ? `Given to the team on ${on} as a goal.` : `Left as it is on ${on}.`;
  if (a.kind === "quick" && !(!ok && text)) return ok ? `Merged. The fix is now part of ${on}.` : `Dropped. Nothing changed on ${on}.`;
  if (!ok) return text ? `Sent back to ${a.actor} on ${on}.` : `Answered. ${on} goes on.`;
  return a.kind === "merge" ? `Merged. The work is now part of ${on}.` : a.kind === "plan" ? `Plan approved. The team on ${on} can start.` : a.kind === "more" ? `Added to the plan. ${on} goes on.` : a.kind === "brief" ? `Saved as the brief of ${on}.` : `Sent to ${a.actor} on ${on}.`;
}

/** Everything that waits for the owner, on every floor. It can be answered right here. */
export function Needs({ s }: { s: LobbyState }) {
  const { needs } = s, [open, setOpen] = useState<number | null>(needs[0]?.id ?? null), [said, setSaid] = useState({ text: "", news: false }), before = useRef(needs.length), box = useRef<HTMLElement>(null);
  // Something new in an empty list opens by itself. After an answer the next one
  // stays folded, so a second click can never land on a card nobody has read.
  useEffect(() => { if (!before.current && needs.length) { setOpen(needs[0]!.id); setSaid((old) => (old.news ? old : { text: "", news: false })); } before.current = needs.length; }, [needs]);
  useGone(needs, (a) => { setSaid({ text: `${a.floorName}: ${movedOn(a)}`, news: true }); if (open === a.id) setOpen(null); });
  const answered = (a: Need) => (ok: boolean, text: string, note = "") => {
    // With a note, something else happened first, so nothing is merged yet.
    setSaid(note ? { text: `${a.floorName}: ${note}`, news: true } : { text: thanks(a, ok, text), news: false }); setOpen(null);
    if (ok && !note && (a.kind === "merge" || a.kind === "quick")) play("merged");
    // A long card just folded, so go back to where the confirmation is.
    if (box.current!.getBoundingClientRect().top < 0) box.current!.scrollIntoView({ block: "start" });
  };
  return (
    <section className={`frame desk${needs.length ? " busy" : ""}`} aria-label="Needs you" ref={box}>
      <h2>Needs you {needs.length > 0 && <b>{needs.length}</b>}</h2>
      <div role="status">{said.text && <p className={`lb-said${said.news ? " is-news" : ""}`}><Icon kind={said.news ? "turn" : "done"} color={said.news ? "#ffcb5c" : "#7fe0a8"} /> <span>{said.text}</span></p>}</div>
      {needs.length === 0 && <p className="empty">Nothing right now. When any floor has a plan, a question or finished work for you, it appears here.</p>}
      <ul className="lb-needs">{needs.map((a) => (
        <li key={a.id} className={open === a.id ? "is-open" : ""}>
          <button className="lb-fold" aria-expanded={open === a.id} onClick={() => setOpen(open === a.id ? null : a.id)} style={{ ["--paper" as string]: paperOf(a.floor_id).wall }}>
            <Portrait name={a.actor} />
            <span className="on">{a.floorName}</span><strong>{headline(a)}</strong>
            {open !== a.id && <span className="gist">{gist(a)}</span>}
            <i className="caret" aria-hidden />
          </button>
          {open === a.id && <Full a={a} done={answered(a)} />}
        </li>
      ))}</ul>
    </section>
  );
}

/** The same card as on its floor. What it needs to know comes from that floor while it is open. */
function Full({ a, done }: { a: Need; done: (ok: boolean, text: string, note?: string) => void }) {
  const [s, setS] = useState<OpenState | null>(null), [diff, setDiff] = useState<{ title: string; path: string } | null>(null);
  useEffect(() => listen(a.floor_id, (x) => { if (x.floor) setS(x); }, () => {}), [a.floor_id]);
  if (!s) return <p className="empty lb-wait">Getting the details…</p>;
  const now = s.approvals.find((x) => x.id === a.id) ?? a;
  return (
    <>
      <ApprovalCard a={now} s={s} done={done} showDiff={() => setDiff({ title: "Everything waiting to merge", path: "goal/diff" })} showTask={(t) => setDiff({ title: t.title, path: `tasks/${t.id}/diff` })} />
      <p className="lb-go"><a href={at(a.floor_id).home}>Go up to {a.floorName}</a></p>
      {diff && <Diff {...diff} floor={a.floor_id} close={() => setDiff(null)} />}
    </>
  );
}
