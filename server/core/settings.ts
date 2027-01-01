// Every setting, in one list. The page is built from it and the platform reads
// from it, so nothing can be shown that does nothing.

export type Value = string | number | boolean;
export interface Setting {
  key: string; section: string; label: string; help: string; default: Value;
  kind: "number" | "choice" | "switch" | "text";
  min?: number; max?: number; step?: number; unit?: string;
  options?: { value: string; label: string; help?: string }[];
  advanced?: boolean;
  /** Settings for the whole company cannot differ between floors. */
  companyOnly?: boolean;
}

const model = (key: string, who: string, extra: Partial<Setting> = {}): Setting => ({
  key: `model.${key}`, section: "Models", label: who, kind: "choice", default: "same", advanced: true,
  help: "A stronger model does better work and uses more of your Claude plan.",
  options: [{ value: "same", label: "Same as the floor" }, { value: "haiku", label: "Haiku", help: "Lightest" }, { value: "sonnet", label: "Sonnet", help: "Balanced" }, { value: "opus", label: "Opus", help: "Strongest" }], ...extra,
});
const effort = (key: string, who: string, extra: Partial<Setting> = {}): Setting => ({
  key: `effort.${key}`, section: "Effort", label: who, kind: "choice", default: "default", advanced: true,
  help: "How long they think before acting. Not every model has every level.",
  options: [{ value: "default", label: "Claude's own choice" }, { value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }, { value: "xhigh", label: "Very high" }, { value: "max", label: "Highest" }], ...extra,
});
const words = (key: string, who: string, help: string): Setting => ({ key: `say.${key}`, section: "Standing instructions", label: who, kind: "text", default: "", max: 2000, advanced: true, help });

export const settings: Setting[] = [
  { key: "people.atOnce", section: "Pace and usage", label: "People working at once", kind: "number", default: 2, min: 1, max: 6, unit: "people", companyOnly: true,
    help: "Across the whole building. The rest wait their turn. More is faster, but uses your Claude plan and this computer's memory faster too." },
  { key: "usage.pauseAt", section: "Pace and usage", label: "Pause when your Claude plan is this full", kind: "number", default: 90, min: 50, max: 100, step: 5, unit: "%", companyOnly: true,
    help: "New work waits for the reset. This leaves you some room for your own use of Claude." },

  { key: "contractors.policy", section: "Contractors", label: "Bringing in contractors", kind: "choice", default: "ask",
    help: "Contractors are temporary. They come for one job and leave when it is done.",
    options: [
      { value: "ask", label: "Ask me first", help: "They show in the plan you approve, or as a request while work is going on. Missions on Autopilot use the number you set when you start them." },
      { value: "auto", label: "When needed", help: "The manager brings them in without a separate request, up to the limit below. You still see them in every plan you approve." },
      { value: "off", label: "Never", help: "Only the people you hired and the floor's own team." }] },
  { key: "contractors.perGoal", section: "Contractors", label: "Most contractors for one goal", kind: "number", default: 3, min: 1, max: 8, unit: "people", help: "Counts people who build. Investigators have their own limit." },
  { key: "scouts.perGoal", section: "Contractors", label: "Investigators for one goal", kind: "number", default: 3, min: 0, max: 10, unit: "times",
    help: "Someone sent to look into one question and report back, for example to find the cause of a bug. They can only read, so they come without asking. 0 turns this off." },

  { key: "quick.merge", section: "Quick desk", label: "Quick fixes", kind: "choice", default: "auto", help: "What happens once an intern's fix passed the tests and the review.",
    options: [{ value: "auto", label: "Merge by themselves", help: "You can still cancel a fix, keep one back to merge yourself, or undo it later. Without automatic checks on a floor, you are always asked." }, { value: "ask", label: "Ask me first", help: "Every fix waits for your click." }] },
  { key: "quick.files", section: "Quick desk", label: "Most files a quick fix may change", kind: "number", default: 6, min: 1, max: 20, unit: "files", advanced: true, help: "A bigger change goes to the floor manager as a suggested goal." },

  { key: "projects.folder", section: "Projects", label: "Where new projects go", kind: "text", default: "", max: 400, companyOnly: true, help: "Leave this empty to put them next to the JECH_Enterprise folder. You can still pick another place each time." },
  { key: "pictures.take", section: "Projects", label: "Let the team see and try the page", kind: "switch", default: true, help: "When work changes a page, a hidden browser without internet takes pictures on a desktop and a phone size, and the reviewer uses the page with made-up content before approving. You see before and after. It uses a little more of your Claude plan." },
  { key: "computer.awake", section: "Projects", label: "Keep the computer awake while a team works", kind: "switch", default: true, companyOnly: true, help: "Works on Windows, and only while the app is open. Closing a laptop's lid can still put it to sleep." },

  { key: "goals.mode", section: "New goals and missions", label: "How much the team asks you", kind: "choice", default: "milestone", help: "What is selected when you start something new. You can still change it each time.",
    options: [{ value: "supervised", label: "Supervised", help: "You approve the plan, every finished task, and the merge." }, { value: "milestone", label: "Milestone", help: "You approve each plan and each merge." }] },
  { key: "missions.hours", section: "New goals and missions", label: "Time limit for missions", kind: "number", default: 4, min: 0.5, max: 48, step: 0.5, unit: "hours", help: "Suggested when you start a mission." },
  { key: "missions.tasks", section: "New goals and missions", label: "Task limit for missions", kind: "number", default: 12, min: 1, max: 60, unit: "tasks", help: "Suggested when you start a mission." },
  { key: "missions.contractors", section: "New goals and missions", label: "Contractors on Autopilot", kind: "number", default: 2, min: 0, max: 10, unit: "people", help: "Suggested when you start a mission on Autopilot. It is how many may come without asking while you are away." },

  model("manager", "Floor manager"), model("builder", "Builders and hired makers"), model("contractor", "Contractors"), model("intern", "Interns at the quick desk"), model("reviewer", "Reviewer"), model("adviser", "Advisers"), model("scout", "Investigators"),
  model("chief", "Valerie", { companyOnly: true, default: "sonnet", options: [{ value: "haiku", label: "Haiku", help: "Lightest" }, { value: "sonnet", label: "Sonnet", help: "Balanced" }, { value: "opus", label: "Opus", help: "Strongest" }] }),
  effort("manager", "Floor manager"), effort("builder", "Builders and hired makers"), effort("contractor", "Contractors"), effort("intern", "Interns at the quick desk"), effort("reviewer", "Reviewer"), effort("adviser", "Advisers"), effort("scout", "Investigators"), effort("chief", "Valerie", { companyOnly: true }),

  { key: "plan.maxTasks", section: "How work is split", label: "Most tasks in one plan", kind: "number", default: 12, min: 1, max: 20, unit: "tasks", advanced: true, help: "Smaller plans are easier to check." },
  { key: "plan.extensions", section: "How work is split", label: "Times a plan may grow", kind: "number", default: 2, min: 0, max: 6, unit: "times", advanced: true, help: "When a builder finds that something else must happen first or a task is bigger than planned, the manager can add tasks. You approve them, except on Autopilot." },
  { key: "tasks.tries", section: "When things go wrong", label: "Tries before a task comes to you", kind: "number", default: 3, min: 1, max: 6, unit: "tries", advanced: true, help: "On Autopilot the task is skipped and reported instead." },
  { key: "tasks.helpAfter", section: "When things go wrong", label: "Failed tries before someone else may take over", kind: "number", default: 2, min: 1, max: 5, unit: "tries", advanced: true, help: "The manager then decides whether a specialist or a contractor with fresh eyes should finish it." },
  { key: "agents.quietMinutes", section: "When things go wrong", label: "Restart someone who goes silent after", kind: "number", default: 15, min: 3, max: 60, unit: "minutes", advanced: true, help: "Long test runs are also silent, so keep this above your slowest one." },
  { key: "agents.restarts", section: "When things go wrong", label: "Restarts before giving up", kind: "number", default: 2, min: 0, max: 5, unit: "times", advanced: true, help: "For someone who stops unexpectedly." },
  { key: "agents.maxSteps", section: "When things go wrong", label: "Most steps in one go", kind: "number", default: 0, min: 0, max: 500, step: 10, unit: "steps", advanced: true, help: "A stop for someone going in circles. 0 means no limit." },

  { key: "ask.manager", section: "Who talks to whom", label: "Questions a builder may ask the manager", kind: "number", default: 3, min: 0, max: 10, unit: "per task", advanced: true, help: "Each one uses a little of your Claude plan." },
  { key: "ask.owner", section: "Who talks to whom", label: "Questions the team may ask you", kind: "number", default: 3, min: 0, max: 10, unit: "per task or plan", advanced: true, help: "After that they decide and tell you what they chose." },
  { key: "ask.advisers", section: "Who talks to whom", label: "Times the manager may ask advisers", kind: "number", default: 3, min: 0, max: 10, unit: "per plan", advanced: true, help: "Advisers who work on a schedule still do." },
  { key: "advisers.perTask", section: "Who talks to whom", label: "Advisers who may look at one task", kind: "number", default: 2, min: 0, max: 4, unit: "advisers", advanced: true, help: "Before the reviewer decides." },
  { key: "review.style", section: "Who talks to whom", label: "How strict the reviewer is", kind: "choice", default: "balanced", advanced: true, help: "The reviewer always checks that a task does what it should.",
    options: [{ value: "quick", label: "Essentials only", help: "Sends back only what is broken or missing." }, { value: "balanced", label: "Balanced", help: "Real problems, not taste." }, { value: "thorough", label: "Thorough", help: "Also unusual cases, clarity and upkeep. Expect more rounds." }] },
  { key: "commands.outside", section: "Who talks to whom", label: "Commands the sandbox does not cover", kind: "choice", default: "ask", advanced: true, help: "Commands inside the sandbox never need you.",
    options: [{ value: "ask", label: "Ask me", help: "On Autopilot they are refused." }, { value: "refuse", label: "Always refuse", help: "The team must find another way." }] },
  { key: "packages.policy", section: "Who talks to whom", label: "Adding packages from the internet", kind: "choice", default: "ask", advanced: true, help: "The platform downloads them. Their own install scripts never run.",
    options: [{ value: "ask", label: "Ask me", help: "On Autopilot the team does without." }, { value: "allow", label: "Allow", help: "Also on Autopilot. You see new packages in the changes before you merge." }, { value: "refuse", label: "Never", help: "The team does without." }] },
  { key: "lessons.suggest", section: "Who talks to whom", label: "Suggest lessons after a goal", kind: "switch", default: true, advanced: true, help: "When something went wrong on the way, the manager looks at why and suggests what to remember. You keep or drop each one in Reports. Uses a little of your Claude plan." },
  { key: "notes.keep", section: "Who talks to whom", label: "Hired people keep notes", kind: "switch", default: true, advanced: true, help: "They remember useful facts about each project. You can read and change them on their page." },

  words("everyone", "Everyone", "House rules for the whole team, for example \"Use British spelling\" or \"Never add packages\"."),
  words("manager", "Floor manager", "For example \"Prefer three small tasks over one big one\"."),
  words("builder", "Builders, makers and contractors", "For example \"Follow the style guide in docs/style.md\"."),
  words("reviewer", "Reviewer", "For example \"Always check that new text is easy to read\"."),
  words("adviser", "Advisers and investigators", "For example \"At most three findings\"."),
];
const byKey = new Map(settings.map((s) => [s.key, s]));

export function settingFor(key: string): Setting {
  const s = byKey.get(key);
  if (!s) throw new Error("there is no such setting");
  return s;
}
/** A clean value, or an error that says what is wrong. */
export function checkValue(s: Setting, raw: unknown): Value {
  if (s.kind === "switch") { if (typeof raw !== "boolean") throw new Error(`${s.label}: choose on or off`); return raw; }
  if (s.kind === "choice") { if (!s.options!.some((o) => o.value === raw)) throw new Error(`${s.label}: choose one of the options`); return raw as string; }
  if (s.kind === "text") {
    const text = String(raw ?? "").trim();
    if (text.length > s.max!) throw new Error(`${s.label}: keep it under ${s.max} letters`);
    return text;
  }
  const n = typeof raw === "string" && !raw.trim() ? NaN : Number(raw), step = s.step ?? 1;
  if (!(n >= s.min! && n <= s.max!)) throw new Error(`${s.label}: choose a number from ${s.min} to ${s.max}`);
  return Math.round(Math.round(n / step) * step * 100) / 100;
}
