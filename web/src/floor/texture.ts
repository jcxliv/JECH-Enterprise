import { CanvasSource, Texture } from "pixi.js";
import type { Pix } from "./pix.ts";

export const texture = (pix: Pix): Texture => new Texture({ source: new CanvasSource({ resource: pix.canvas, scaleMode: "nearest" }) });
