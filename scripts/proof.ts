// Proves the riskiest assumption: we can drive the user's signed-in Claude Code
// on their subscription, route approvals through the platform, and resume.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { claudeEngine } from "../server/agents/claude.ts";
import type { AgentEvent, AgentSession, AgentStart } from "../server/agents/engine.ts";
import { PlatformMcp } from "../server/mcp/server.ts";

const root = join(homedir(), ".jech", "proof");
mkdirSync(root, { recursive: true });
const cwd = mkdtempSync(join(root, "run-"));
execFileSync("git", ["init", "-q"], { cwd });

const asked: { command: string; decision: string }[] = [];
const mcp = new PlatformMcp<{ agent: string }>([{
  name: "approve",
  description: "Ask the person for permission",
  inputSchema: { type: "object", properties: { tool_name: { type: "string" }, input: { type: "object" } }, required: ["tool_name", "input"] },
  run({ input }) {
    const command = String(input?.command ?? "");
    const ok = command.includes("approved.txt") && !command.includes("denied.txt");
    asked.push({ command, decision: ok ? "allow" : "deny" });
    return ok ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: "The owner said no to this command." };
  },
}]);
await mcp.listen();

const seen: AgentEvent[] = [];
function turn(session: AgentSession): Promise<Extract<AgentEvent, { type: "turn_done" }>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("no answer within 3 minutes")), 180_000);
    const off = session.onEvent((e) => {
      seen.push(e);
      if (e.type === "ready") console.log(`  started: model=${e.model} auth=${e.auth} mcp=${e.mcp.map((s) => `${s.name}:${s.status}`)}`);
      if (e.type === "tool") console.log(`  tool: ${e.name} ${JSON.stringify(e.input).slice(0, 120)}`);
      if (e.type === "usage_limit") console.log(`  usage: ${JSON.stringify(e)}`);
      if (e.type === "turn_done") { clearTimeout(timer); off(); resolve(e); }
      if (e.type === "exit") { clearTimeout(timer); off(); reject(new Error(`exited early: ${e.code} ${e.stderr}`)); }
    });
  });
}
const checks: [string, boolean][] = [];
const check = (name: string, ok: boolean) => { checks.push([name, ok]); console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); };

const base: Omit<AgentStart, "prompt"> = { cwd, model: "haiku", platform: { url: mcp.url, token: mcp.register({ agent: "proof" }) } };
let session: AgentSession | undefined;
try {
  session = claudeEngine.start({ ...base, prompt:
    "This is a connection test. Remember the code word MAPLE. Use the Bash tool to run exactly `touch approved.txt`. " +
    "Then, as a separate Bash call, run exactly `touch denied.txt`. If a command is refused, do not retry or work around it. Then reply with only: DONE" });
  const first = await turn(session);
  const ready = seen.find((e) => e.type === "ready");
  check("runs on the subscription, not an API key", ready?.type === "ready" && ready.auth === "none");
  check("streams live events", seen.some((e) => e.type === "tool"));
  check("first turn finished", first.ok);
  check("approved command ran", existsSync(join(cwd, "approved.txt")) && asked.some((a) => a.decision === "allow"));
  check("denied command was blocked", !existsSync(join(cwd, "denied.txt")) && asked.some((a) => a.decision === "deny"));

  session.send("Reply with only the word SECOND.");
  check("accepts a second message in the same session", /SECOND/i.test((await turn(session)).result));

  const id = session.sessionId;
  await session.stop();
  session = claudeEngine.start({ ...base, resume: id, prompt: "What was the code word? Reply with only that word." });
  check("remembers after stop and resume", /MAPLE/i.test((await turn(session)).result));
} catch (err) {
  check(`no unexpected error (${err instanceof Error ? err.message : err})`, false);
} finally {
  await session?.stop();
  await mcp.close();
  rmSync(cwd, { recursive: true, force: true });
}
console.log("approvals:", JSON.stringify(asked));
const failed = checks.filter(([, ok]) => !ok).length;
console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exitCode = failed ? 1 : 0;
