import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./styles.css";
import "./building/building.css";
import "./floor/floor.css";
import "./project/project.css";
import "./game/game.css";
import "./mission/mission.css";
import "./team/team.css";
import "./lobby/lobby.css";
import "./open/open.css";
import "./settings/settings.css";
import "./quick/quick.css";
import "./reports/reports.css";

createRoot(document.getElementById("root")!).render(<App />);
