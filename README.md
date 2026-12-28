# JECH Enterprise

A local, gamified workspace where each floor is a software project with its own team of Claude agents. You give a floor a goal. Morgan plans it, Robin and Sam build it, Quinn reviews it, and you approve what reaches your main branch.

The Floor tab shows the team at work. The Project tab shows what your project is, what each merged goal changed, and lets you try it or undo a change. One floor is open at a time. Each project keeps its own floor, so its history and XP are there when you reopen it.

## Set up

You need Linux, or Windows with WSL2, plus:

- Node 24 or later
- Claude Code, installed and signed in with your own account (`claude`)
- `sudo apt-get install bubblewrap socat`

```bash
npm install
npm start
```

Open the full link it prints. The link contains a private key, so don't share it.

No project handy? `npm run sample` makes a small notes page to practise on. `npm run demo` shows the floor with a scripted fake team and uses none of your Claude plan.

## How work gets done

1. Morgan reads the project and proposes tasks. Nothing starts until you approve.
2. Each task gets its own git worktree and builder. Up to two run at once.
3. The platform runs your test command, then Quinn reviews the change.
4. Accepted work is combined on the `jech/work` branch and tested again if anything else changed.
5. You approve the merge into main. Three failed tries on a task also come to you.

## The team, and hiring

Every floor has a core team: Morgan plans, Robin and Sam build, Quinn reviews. You can hire specialists on the Team tab.

- **Makers** (test engineer, bug hunter, designer, documentation writer) change files in their own work folder. Their work is tested and reviewed like everyone else's.
- **Advisers** (alignment lead, code quality reviewer, security reviewer, user experience reviewer) only read. Their advice reaches Morgan and your approval card, and never blocks a merge.
- **Contractors** are brought in by Morgan, without being asked, for work where a mistake could get past the tests and Quinn, such as translations, encryption or legal text, or when a task has failed twice. The plan says why. You approve each one, except on Autopilot, where only the number you allowed in advance can start. They leave when their tasks end, and you can offer them a full-time job.

Employees belong to the company and can work on several floors, with separate notes on each project. They are the same Claude with a focused job description, and they only use your plan while they work. Nobody hired can hire others, approve work, reach main or get more access than Robin and Sam.

A **project brief** says what the project is for. Morgan can draft it and you approve it. Everyone works from it, and the alignment lead checks against it.

## Goals, missions and Autopilot

A **goal** is one feature or fix. A **mission** is something bigger with a finish condition: Morgan plans one milestone at a time and replans after each. The team may only stop when the tests pass and Quinn agrees the finish condition is met, or when it reaches your time or task limit or makes no progress twice in a row.

- **Supervised:** you approve the plan, every finished task and the merge.
- **Milestone:** you approve each plan and each merge.
- **Autopilot** (missions only): nothing waits for you. Unusual commands are refused, Morgan answers questions, and stuck tasks are skipped and reported. Work collects on `jech/work`, and main never changes until you approve the final report. Keep the computer awake and the app open.

## Who decides what

Agents judge how to do the work. Ordinary code decides task status, runs the tests, commits, merges and enforces limits, so an agent cannot mark its own work as done.

## Safety

- Agents can only change files in their own work folder.
- With `socat` installed, agents' shell commands run in Claude Code's sandbox. Without it, every command asks you first.
- Your test and setup commands, and anything you run from Try it, cannot see your home folder (except developer tools such as Node), your Windows drives or your login. Tests and previews have no internet. The setup command does, so it can download packages.
- Agents get a short list of tools: reading, editing and running commands. The manager and reviewer can only read.
- The app only listens on this computer and needs the private key.

## Your Claude account

JECH Enterprise starts the `claude` program you installed and signed in to. It never sees or stores your login, and ignores `ANTHROPIC_API_KEY`. All agents share your plan's limits, and the floor pauses when Claude reports the limit is near. Anyone else using this project needs their own Claude Code and account.

## Where things live

| Path | What |
|---|---|
| `server/agents` | Starting and talking to Claude Code. All launch settings are in `claude.ts` |
| `server/core` | Tasks, git, sandbox, permissions and the floor's loop (`floor.ts`) |
| `server/mcp` | The tools agents use to reach the platform |
| `server/project` | What changed, files and previews |
| `server/game` | XP, levels and trophies, worked out from history |
| `web/src` | The interface, one folder per part |
| `~/.jech` | Your data: history and key in `private`, work folders in `work` |

## Commands

| Command | What it does |
|---|---|
| `npm test` | Tests with a fake agent, free to run |
| `npm run typecheck` | Checks types |
| `npm run proof` | Checks that Claude Code still works the way this app needs (uses a little of your plan) |
| `npm run trial` | One real goal from start to finish on a throwaway project (uses some of your plan). Add `-- --mission` for a small Autopilot mission, or `-- --staff` for one with hired specialists and a contractor |

## License

[MIT](LICENSE). The pixel art is drawn in code and covered by the same license.
