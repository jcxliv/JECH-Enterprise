import { useSyncExternalStore } from "react";

// Three short sounds, made on the spot. Off until the owner turns them on.

const KEY = "jech.sound";
export type Cue = "needs you" | "finished" | "merged";
let on = false;
try { on = localStorage.getItem(KEY) === "on"; } catch { /* Stays off. */ }
let audio: AudioContext | undefined;
const listeners = new Set<() => void>();

export function setSound(next: boolean): void {
  on = next;
  try { localStorage.setItem(KEY, next ? "on" : "off"); } catch { /* Lasts until the page closes. */ }
  for (const l of listeners) l();
  if (next) play("finished");
}
export const useSound = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => on);

// Browsers keep a page silent until the first click or key.
const wake = () => { if (on) { audio ??= new AudioContext(); void audio.resume(); } };
addEventListener("pointerdown", wake); addEventListener("keydown", wake);

const tunes: Record<Cue, [hz: number, at: number, length: number][]> = {
  "needs you": [[659, 0, 0.12], [988, 0.13, 0.22]],
  finished: [[523, 0, 0.08], [659, 0.08, 0.08], [784, 0.16, 0.16]],
  merged: [[523, 0, 0.11], [659, 0.11, 0.11], [784, 0.22, 0.11], [1047, 0.33, 0.34], [659, 0.33, 0.34], [784, 0.5, 0.17]],
};
export function play(cue: Cue): void {
  if (!on) return;
  audio ??= new AudioContext();
  void audio.resume();
  for (const [hz, at, length] of tunes[cue]) {
    const t = audio.currentTime + at + 0.02, tone = audio.createOscillator(), volume = audio.createGain();
    tone.type = "square"; tone.frequency.value = hz;
    volume.gain.setValueAtTime(0, t); volume.gain.linearRampToValueAtTime(0.045, t + 0.01); volume.gain.exponentialRampToValueAtTime(0.0005, t + length);
    tone.connect(volume).connect(audio.destination); tone.start(t); tone.stop(t + length + 0.02);
  }
}
