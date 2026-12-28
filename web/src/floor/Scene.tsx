import { useEffect, useRef, useState } from "react";
import { createScene, type SceneData } from "./scene.ts";

export function Scene({ data }: { data: SceneData }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<Awaited<ReturnType<typeof createScene>>>(undefined);
  const latest = useRef(data);
  const [failed, setFailed] = useState(false);
  latest.current = data;
  useEffect(() => {
    let gone = false;
    createScene(host.current!).then((x) => { if (gone) x.destroy(); else { scene.current = x; x.update(latest.current); } }).catch((err) => { console.error(err); setFailed(true); });
    return () => { gone = true; scene.current?.destroy(); scene.current = undefined; };
  }, []);
  useEffect(() => scene.current?.update(data));
  return <div className="scene" ref={host} role="img" aria-label="Pixel-art view of the team. The list below says the same in words.">{failed && <p className="empty">The floor could not be drawn in this browser. Everything else still works.</p>}</div>;
}
