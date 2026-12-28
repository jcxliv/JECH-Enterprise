# JECH Enterprise

A local, gamified workspace where each floor is a software project with its own team of Claude agents. You give a floor a goal. Morgan plans it, Robin and Sam build it, Quinn reviews it, and you approve what reaches your main branch.

This first version has one floor.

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

No project handy? `npm run sample` makes a small one. `npm run demo` shows the floor with a scripted fake team and uses none of your Claude plan.

## How work gets done

1. Morgan reads the project and proposes tasks. Nothing starts until you approve.
2. Each task gets its own git worktree and builder. Up to two run at once.
3. The platform runs your test command, then Quinn reviews the change.
4. Accepted work is combined on the `jech/work` branch and tested again if anything else changed.
5. You approve the merge into main. Three failed tries on a task also come to you.

Agents judge how to do the work. Ordinary code decides task status, runs the tests, commits, merges and enforces limits, so an agent cannot mark its own work as done.

## Safety

- Agents can only change files in their own work folder.
- With `socat` installed, agents' shell commands run in Claude Code's sandbox. Without it, every command asks you first.
- Your test command runs isolated, with no internet, home folder or Windows drives. The optional setup command does get internet.
- The app only listens on this computer and needs the private key.

## Your Claude account

JECH Enterprise starts the `claude` program you installed and signed in to. It never sees or stores your login, and ignores `ANTHROPIC_API_KEY`. All agents share your plan's limits, and the floor pauses when Claude reports the limit is near. Anyone else using this project needs their own Claude Code and account.

## Where things live

| Path | What |
|---|---|
| `server/agents` | Starting and talking to Claude Code. All launch settings are in `claude.ts` |
| `server/core` | Tasks, git, sandbox, permissions and the floor's loop (`floor.ts`) |
| `server/mcp` | The tools agents use to reach the platform |
| `web/src` | The interface; `scene.ts` draws the floor |
| `~/.jech` | Your data: history and key in `private`, work folders in `work` |

## Commands

| Command | What it does |
|---|---|
| `npm test` | Tests with a fake agent, free to run |
| `npm run typecheck` | Checks types |
| `npm run proof` | Checks that Claude Code still works the way this app needs (uses a little of your plan) |
| `npm run trial` | One real goal from start to finish on a throwaway project (uses some of your plan) |
