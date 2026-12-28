import { useEffect, useRef } from "react";
import { drawPerson, type Pose } from "../floor/person.ts";
import { useLook, type Look } from "./looks.ts";

const standing: Pose = { view: "front", legs: "stand", arms: "down" };
/** The same drawing as on the floor: head and shoulders, or the whole person. */
export function Portrait({ name, look, full }: { name: string; look?: Look; full?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), saved = useLook(name), wear = look ?? saved;
  const area = full ? { x: 1, y: 2, w: 32, h: 46 } : { x: 5, y: 12, w: 24, h: 24 };
  useEffect(() => {
    const c = ref.current!.getContext("2d")!;
    c.clearRect(0, 0, area.w, area.h);
    c.drawImage(drawPerson(wear, standing).canvas, -area.x, -area.y);
  }, [wear, full]);
  return <canvas ref={ref} className={full ? "portrait full" : "portrait"} width={area.w} height={area.h} aria-hidden />;
}
