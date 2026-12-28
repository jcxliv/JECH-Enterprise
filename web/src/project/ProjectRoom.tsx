import type { OpenState } from "../api.ts";

export function ProjectRoom({ s }: { s: OpenState }) {
  return <main className="room">{s.floor.name}</main>;
}
