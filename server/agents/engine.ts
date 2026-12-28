// The one interface the rest of the platform uses to run an agent.
// Claude Code is the first engine; tests use a fake one.

export type AgentEvent =
  | { type: "ready"; sessionId: string; model: string; auth: string; mcp: { name: string; status: string }[] }
  | { type: "text"; text: string }
  | { type: "tool"; id: string; name: string; input: unknown }
  | { type: "tool_result"; id: string; ok: boolean }
  | { type: "usage_limit"; status: string; window?: string; usedPercent?: number; resetsAt?: number }
  | { type: "turn_done"; ok: boolean; result: string; turns: number }
  | { type: "exit"; code: number | null; signal: string | null; stderr: string };

export interface AgentStart {
  cwd: string;
  prompt: string;
  /** Resume this session instead of starting a new one. */
  resume?: string;
  model?: string;
  /** How long to think: low, medium, high, xhigh or max. */
  effort?: string;
  /** Stop after this many steps. */
  maxTurns?: number;
  instructions?: string;
  permissionMode?: "manual" | "acceptEdits" | "plan";
  allowedTools?: string[];
  /** The only built-in tools the agent has. Platform tools are separate. */
  tools?: string[];
  /** Platform MCP endpoint, with a token that belongs to this agent only. */
  platform?: { url: string; token: string };
  /** Extra Claude Code settings, e.g. sandbox rules. */
  settings?: Record<string, unknown>;
}

export interface AgentSession {
  readonly sessionId: string;
  /** Queue another message for the agent. */
  send(text: string): void;
  /** Ask the agent to finish and exit; kills it if it does not. */
  stop(graceMs?: number): Promise<void>;
  onEvent(listener: (event: AgentEvent) => void): () => void;
}

export interface AgentEngine {
  readonly name: string;
  start(options: AgentStart): AgentSession;
}
