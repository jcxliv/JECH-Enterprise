import { useState } from "react";
import { post, type State } from "../api.ts";
import { Emblem, Icon } from "../game/Art.tsx";
import { settingsAt } from "../place.ts";
import { sentence, useAction } from "./useAction.tsx";

const KEY = "jech.no-pictures", said = () => { try { return !!localStorage.getItem(KEY); } catch { return false; } };

/**
 * Offers the small browser that takes pictures of pages. In most places it
 * is one line, and gone for good once the owner says no. Settings keep it.
 */
export function SeePages({ s, short, dismiss }: { s: State; short?: boolean; dismiss?: boolean }) {
  const { ready, installing, problem } = s.browser, action = useAction(), [no, setNo] = useState(said);
  if (short || dismiss ? ready || (no && !installing) : false) return null;
  const never = () => { setNo(true); try { localStorage.setItem(KEY, "1"); } catch { /* Then it asks again next time. */ } };
  if (short) return <p className="see is-short"><Emblem id="camera" zoom={1.5} /><span>Pictures of the page, before and after, can show here. <a href={settingsAt(0, "pictures.take")}>Let your team see the page</a></span></p>;
  return (
    <div className="see"><Emblem id="camera" zoom={3} />
      {ready ? <p><b>Your team can see the page.</b> The browser for pictures is installed.</p> : <div>
        <p><b>Let your team see the page</b></p>
        <p>With a small browser of its own, the app takes pictures of your pages. The reviewer looks at them, and you see before and after. It downloads about 120 MB into the app's own folder, and needs no administrator rights.</p>
        {installing ? <p role="status" className="see-busy"><Icon kind="turn" color="#ffcb5c" /> {installing} You can go on with other things.</p> : <>
          {problem && <p className="error" role="alert">It did not work. {sentence(problem)}</p>}
          {action.problem}
          <div className="buttons"><button className="main" disabled={action.busy} onClick={() => action.run(() => post("browser/install"))}>{problem ? "Try again" : "Download it"}</button>{dismiss && <button className="quiet" onClick={never}>No, thanks</button>}</div>
          {dismiss && <small>You can also do this later, in the settings.</small>}
        </>}
      </div>}
    </div>
  );
}
