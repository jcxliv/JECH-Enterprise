import type { OpenState } from "../api.ts";

export function GameRoom({ s }: { s: OpenState }) {
  return <main className="room">Level {s.progress.floor.level}</main>;
}
