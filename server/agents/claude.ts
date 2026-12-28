import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import type { AgentEngine, AgentEvent, AgentSession, AgentStart } from "./engine.ts";

/**
 * Every Claude Code launch setting lives here, so a change in the CLI is a
 * change in one place. We run the user's own installed, signed-in `claude`
 * and never read or handle their credentials.
 *
 * `--bare` is deliberately absent: it ignores the subscription login.
 */
export function claudeArgs(o: AgentStart, sessionId: string): string[] {
  const args = [
    "-p",
    "--input-format", "stream-json",
    "--output-format", "stream-json",
    "--verbose",
    "--setting-sources", "project",
    "--strict-mcp-config",
    "--permission-mode", o.permissionMode ?? "manual",
  ];
  args.push(...(o.resume ? ["--resume", o.resume] : ["--session-id", sessionId]));
  if (o.model) args.push("--model", o.model);
  if (o.effort) args.push("--effort", o.effort);
  if (o.maxTurns) args.push("--max-turns", String(o.maxTurns));
  if (o.instructions) args.push("--append-system-prompt", o.instructions);
  if (o.allowedTools?.length) args.push("--allowedTools", o.allowedTools.join(","));
  if (o.tools) args.push("--tools", o.tools.join(","));
  if (o.settings) args.push("--settings", JSON.stringify(o.settings));
  if (o.platform) {
    args.push("--mcp-config", JSON.stringify({
      mcpServers: {
        jech: {
          type: "http",
          url: o.platform.url,
          // Claude Code expands this from the environment, so the token
          // does not show up in the process list.
          headers: { Authorization: "Bearer ${JECH_AGENT_TOKEN}" },
        },
      },
    }));
    args.push("--permission-prompt-tool", "mcp__jech__approve");
  }
  return args;
}

/** Drop variables that would switch billing to an API key or mark a nested session. */
export function claudeEnv(o: AgentStart, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (key.startsWith("ANTHROPIC_") || key.startsWith("CLAUDE")) continue;
    env[key] = value;
  }
  if (base.CLAUDE_CONFIG_DIR) env.CLAUDE_CONFIG_DIR = base.CLAUDE_CONFIG_DIR;
  // A person may take hours to answer an approval.
  // The owner may take hours to answer a question.
  env.MCP_TOOL_TIMEOUT = env.CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT = String(24 * 60 * 60 * 1000);
  if (o.platform) env.JECH_AGENT_TOKEN = o.platform.token;
  return env;
}

/** Translate one line of Claude Code's stream into platform events. */
export function parseClaudeLine(line: string): AgentEvent[] {
  let m: any;
  try { m = JSON.parse(line); } catch { return []; }
  switch (m?.type) {
    case "system":
      if (m.subtype !== "init") return [];
      return [{ type: "ready", sessionId: m.session_id, model: m.model, auth: m.apiKeySource ?? "unknown", mcp: m.mcp_servers ?? [] }];
    case "assistant":
      return (m.message?.content ?? []).flatMap((b: any): AgentEvent[] => {
        if (b.type === "text" && b.text) return [{ type: "text", text: b.text }];
        if (b.type === "tool_use") return [{ type: "tool", id: b.id, name: b.name, input: b.input }];
        return [];
      });
    case "user":
      if (!Array.isArray(m.message?.content)) return [];
      return m.message.content
        .filter((b: any) => b.type === "tool_result")
        .map((b: any): AgentEvent => ({ type: "tool_result", id: b.tool_use_id, ok: !b.is_error }));
    case "rate_limit_event": {
      const i = m.rate_limit_info ?? {};
      return [{ type: "usage_limit", status: i.status, window: i.rateLimitType, usedPercent: i.utilization, resetsAt: i.resetsAt }];
    }
    case "result":
      return [{ type: "turn_done", ok: !m.is_error, result: m.result ?? m.subtype ?? "", turns: m.num_turns ?? 0 }];
    default:
      return [];
  }
}

/** If the app itself is killed, Linux ends its agents too. Otherwise one could go on alone while a restarted app hands out the same task. */
let withUs: string[] | undefined;
const endsWithUs = (): string[] => (withUs ??= spawnSync("setpriv", ["--pdeathsig", "TERM", "true"]).status === 0 ? ["setpriv", "--pdeathsig", "TERM"] : []);

export const claudeEngine: AgentEngine = {
  name: "claude",
  start(options: AgentStart): AgentSession {
    const sessionId = options.resume ?? randomUUID();
    const [program, ...args] = [...endsWithUs(), "claude", ...claudeArgs(options, sessionId)];
    const child = spawn(program!, args, {
      cwd: options.cwd,
      env: claudeEnv(options),
      stdio: ["pipe", "pipe", "pipe"],
    });
    const listeners = new Set<(e: AgentEvent) => void>();
    const emit = (e: AgentEvent) => { for (const l of listeners) l(e); };
    let stderr = "";
    let exited = false;

    child.stderr.setEncoding("utf8").on("data", (d: string) => { stderr = (stderr + d).slice(-4000); });
    child.stdin.on("error", () => { /* the exit event reports the failure */ });
    createInterface({ input: child.stdout }).on("line", (line) => parseClaudeLine(line).forEach(emit));

    const finished = new Promise<void>((resolve) => {
      const done = (code: number | null, signal: string | null) => {
        if (exited) return;
        exited = true;
        emit({ type: "exit", code, signal, stderr });
        resolve();
      };
      child.on("close", done);
      child.on("error", (err) => { stderr += String(err); done(null, null); });
    });

    const send = (text: string) => {
      if (exited || child.stdin.writableEnded) throw new Error("agent is not running");
      child.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n");
    };
    send(options.prompt);

    return {
      sessionId,
      send,
      onEvent(l) { listeners.add(l); return () => listeners.delete(l); },
      async stop(graceMs = 5000) {
        if (exited) return;
        child.stdin.end();
        const term = setTimeout(() => child.kill("SIGTERM"), graceMs);
        const kill = setTimeout(() => child.kill("SIGKILL"), graceMs * 2);
        await finished;
        clearTimeout(term); clearTimeout(kill);
      },
    };
  },
};
