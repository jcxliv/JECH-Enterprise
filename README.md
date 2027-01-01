# JECH Enterprise

A local, gamified workspace where each floor is a project with its own team of Claude agents. You give a floor a goal. A manager plans it, builders build it, a reviewer checks it, and you approve what reaches your main branch. Small changes and questions go to a quick desk, next to the bigger work.

The Floor tab shows the team at work. The Project tab shows what your project is, what each merged goal changed, and lets you try it or undo a change. Several floors can be open at once, and each project keeps its own floor, so its history and XP are there when you reopen it.

## The building

The app opens in the lobby. It shows what needs you on every floor, what each floor is doing, and Valerie, your chief of staff. Tell her what you want, even just an idea: she suggests a new floor, a department, work for a floor you have or a quick fix, on a card you can change. Questions about a project she passes on to its floor, and the answer comes back to you. She starts, approves and merges nothing.

## Opening a floor

- **Something new:** say what you are making and give it a name. The app creates the folder next to the JECH_Enterprise folder (or wherever you choose), with a small working start and tests.
- **A folder you have:** pick it by clicking, on the Linux or the Windows side. If it has no git history yet, the app offers to start one and shows what goes in.
- **A department:** another team for a project that is open, for example for testing or design. Each has its own line of work. When two change the same thing, the second one's team first combines both and tests the result.

What you choose as its purpose sets the starting files, the suggested people, what the team pays attention to and how work is checked: website, web app, game, automation, data and charts, writing, research, other software, or something else in your own words.

**The test command** is how work gets checked without taking an agent's word for it. The app looks for one, or the team sets tests up as its first task. You can also choose no tests: then only the reviewer checks, cards say "reviewed, not tested", and Autopilot is off for that floor.

**Research floors** answer questions with a report where every claim has a source. They can search and read public web pages, but have no command line and see no other project. Instead of running tests, the reviewer opens every source.

Everyone in the building shares one limit on how many people work at once (2, unless you change it). The rest wait their turn, and floors higher in your order go first. Work you give to a busy floor waits in line and starts by itself.

## Set up

You need Linux, or Windows with WSL2, plus:

- Node 24 or later
- Claude Code, installed and signed in with your own account (`claude`)
- `sudo apt-get install bubblewrap socat` (add `poppler-utils` if research floors should read long PDFs)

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

## The quick desk

Every floor has a small desk for things that are not worth a plan:

- **A quick fix:** an intern makes one small change in a folder of its own. The tests run and the reviewer checks it, like everything else. Then it goes into main **by itself**, even while the team is in the middle of something bigger. The team takes it in between milestones, or when its own work is merged.
- **A question:** someone reads the project and answers in plain words. Nothing changes.

You can cancel a fix while it is being made, keep one back to merge it yourself, or undo it later. In the settings you can switch to approving every fix. On a floor without automatic checks you always approve them. When a request needs a new package, many files, a choice from you or a third try, the intern stops and suggests it as a goal for the team.

Interns come for one ticket. They skip the planning, leave no notes and never use up the team's last place to work.

## Reports and lessons

The Reports tab shows a floor's **main work**, **small changes**, **answers**, **lessons** and **advice**, each with who did it and how it went.

Everyone starts each task with a clear head, so what a floor learned has to be written down. After a goal where something went wrong, the manager looks at why and suggests up to three **lessons**. You keep, change or drop each one, and nothing counts before you keep it. The core team, contractors and interns read the kept ones, the floor's **handbook**, before every task. Lessons cannot change what anyone is allowed to do. The page also shows how often work passed at the first try, before and after.

XP and levels are for fun. They show merged work and unlock things to look at, and make nobody better at the job.

## The team, and hiring

Every floor has its own core team: a manager who plans, two builders and a reviewer. On your first floor they are Morgan, Robin, Sam and Quinn. You can hire specialists on the Team tab.

- **Makers** (test engineer, bug hunter, designer, documentation writer) change files in their own work folder. Their work is tested and reviewed like everyone else's.
- **Advisers** (alignment lead, code quality reviewer, security reviewer, user experience reviewer) only read. Their advice reaches Morgan and your approval card, and never blocks a merge.
- **Contractors** are brought in by Morgan, without being asked, when the work calls for a separate person: knowledge nobody here has, the same change in many places, an independent check of risky work, parts that can be done side by side, or fresh eyes on a task that keeps failing. The plan says why. You approve each one, except on Autopilot, where only the number you allowed in advance can start. They leave when their tasks end, and you can offer them a full-time job.

- **Investigators** are contractors who only read. The manager or a builder sends one to answer a question that takes a lot of reading, such as what causes a bug, and several can look side by side.

A plan can also grow: when a builder finds that the goal needs something else, the manager can add tasks, and you approve them.

Employees belong to the company and can work on several floors, with separate notes on each project. They are the same Claude with a focused job description, and they only use your plan while they work. Nobody hired can hire others, approve work, reach main or get more access than Robin and Sam.

A **project brief** says what the project is for. Morgan can draft it and you approve it. Everyone works from it, and the alignment lead checks against it.

## Seeing and trying the page

When a change can be seen, a hidden browser without internet takes pictures of the page on a desktop and a phone size. Builders can look at their work, the reviewer and advisers get the pictures, and you see before and after when you approve. The settings page installs that browser with one click (about 120 MB in `~/.jech/browser`, no administrator rights). You can turn all of this off.

A page can look fine while it is empty and still be no joy to use. So the team also uses it:

- Everyone who builds or reviews can **try the page** like a person: type, press, choose, drag and reload, on a phone or a desktop. They get back what happened, what is on each screen, what the page reported, and pictures.
- A reviewer has to try a changed page before approving it, or say why that would not help.
- Before a mission ends, the reviewer uses the whole page **as a first visitor**, with made-up content, and says what gets in the way. The manager can plan one more milestone for it, and you see it on the merge card, with pictures of the page in use.

The page runs without internet, and nothing it saves while it is tried ends up in your project.

## Goals, missions and Autopilot

A **goal** is one feature or fix. A **mission** is something bigger with a finish condition: Morgan plans one milestone at a time and replans after each. The team may only stop when the tests pass and Quinn agrees the finish condition is met, or when it reaches your time or task limit or makes no progress twice in a row.

- **Supervised:** you approve the plan, every finished task and the merge.
- **Milestone:** you approve each plan and each merge.
- **Autopilot** (missions only): nothing waits for you. Unusual commands are refused, Morgan answers questions, and stuck tasks are skipped and reported. Work collects on `jech/work` and stays out of main until you approve the final report.

### Overnight

A mission can start at a set time. While a team works, the app keeps Windows from falling asleep, as long as it stays open and a laptop's lid stays open too. If your Claude plan runs out, work waits for the reset and goes on by itself, also after the app was closed and opened again. If the internet drops, agents try again until it is back. None of that waiting counts toward a mission's time limit. In the morning, the lobby shows what was finished, skipped and refused.

## Publishing to GitHub

The Project tab can send your main branch to GitHub, using the sign-in of GitHub's own `gh` program. It first shows what would go out and warns about passwords, keys and personal details, including ones that only exist in older versions. Nothing is sent before you click, unapproved work stays here, and newer work on GitHub is never overwritten. Agents cannot publish.

## Who decides what

Agents judge how to do the work. Ordinary code decides task status, runs the tests, commits, merges and enforces limits, so an agent cannot mark its own work as done.

## Safety

- Agents can only change files in their own work folder.
- With `socat` installed, agents' shell commands run in Claude Code's sandbox. Without it, every command asks you first.
- Your test and setup commands, and anything you run from Try it, cannot see your home folder (except developer tools such as Node), your Windows drives or your login. Tests and previews have no internet. The setup command does, so it can download packages. When a task needs a new package, the builder asks, you approve, and the platform installs it without running the package's own install scripts.
- Agents get a short list of tools: reading, editing and running commands. The manager and reviewer can only read. Only research floors can use the web.
- The app only listens on this computer and needs the private key.

## Settings

The gear icon opens the settings, for the whole company or for one floor. Basic settings cover pace, contractors and how much the team asks you. Advanced settings cover the model and effort for each role, how work is split, what happens when things go wrong, who may ask whom, and standing instructions. Some things cannot be turned off: every change is reviewed, and tested wherever the project has tests, nothing reaches main that you did not ask for, and everyone works in their own folder and in the sandbox.

## Your Claude account

JECH Enterprise starts the `claude` program you installed and signed in to. It never sees or stores your login, and ignores `ANTHROPIC_API_KEY`. All agents share your plan's limits, and work pauses when Claude reports the limit is near, until the plan resets. Anyone else using this project needs their own Claude Code and account.

## Where things live

| Path | What |
|---|---|
| `server/agents` | Starting and talking to Claude Code. All launch settings are in `claude.ts` |
| `server/core` | Tasks, git, sandbox, permissions and the floor's loop (`floor.ts`) |
| `server/mcp` | The tools agents use to reach the platform |
| `server/project` | Opening folders, starting files, what changed, previews, pictures and publishing |
| `server/game` | XP, levels and trophies, worked out from history |
| `web/src` | The interface, one folder per part |
| `~/.jech` | Your data: history and key in `private`, work folders in `work`, pictures of pages in `pictures` |

## Commands

| Command | What it does |
|---|---|
| `npm test` | Tests with a fake agent, free to run |
| `npm run typecheck` | Checks types |
| `npm run proof` | Checks that Claude Code still works the way this app needs (uses a little of your plan) |
| `node scripts/desk.ts` | Ten small requests to real interns while a team builds something, on a throwaway copy (uses some of your plan) |
| `npm run trial` | One real goal from start to finish on a throwaway project (uses some of your plan). Add `-- --mission` for a small Autopilot mission, `-- --building` for two floors at once, or `-- --staff` for one with hired specialists and a contractor |
| `node scripts/valerie.ts` | Asks the real Valerie 24 different things and checks what she suggests (uses a little of your plan) |
| `node scripts/rehearsal.ts <project>` | A rehearsal for the night on a copy of a project, with a crash and a pretend plan limit (uses some of your plan, up to 40 minutes) |

## License

[MIT](LICENSE). The pixel art is drawn in code and covered by the same license.
