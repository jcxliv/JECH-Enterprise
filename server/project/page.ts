import { closeSync, constants, createReadStream, existsSync, fstatSync, openSync, realpathSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, relative, sep } from "node:path";
import { pipeline } from "node:stream";

const text = (t: string) => `text/${t}; charset=utf-8`;
const types: Record<string, string> = {
  ".html": text("html"), ".htm": text("html"), ".css": text("css"), ".js": text("javascript"), ".mjs": text("javascript"), ".txt": text("plain"), ".md": text("plain"), ".csv": text("csv"),
  ".json": "application/json", ".map": "application/json", ".webmanifest": "application/manifest+json", ".xml": "application/xml", ".wasm": "application/wasm", ".pdf": "application/pdf",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".mp4": "video/mp4", ".webm": "video/webm",
};

/** Where a project's web page usually is, in order. */
const places = ["", "public", "dist", "build", "docs", "www", "site"];
export const hasPage = (paths: string[]) => places.some((p) => paths.includes(join(p, "index.html")));

/** The real file for an address, or null if there is none or it is outside the folder. */
export function findFile(root: string, address: string): { file: string; folder: boolean } | null {
  let parts: string[];
  try { parts = decodeURIComponent(address.split(/[?#]/)[0]!).split("/").filter(Boolean); } catch { return null; }
  // Hidden files such as .git and .env are never part of a page.
  const hidden = (p: string) => p.startsWith(".") && p !== ".well-known";
  if (parts.some((p) => hidden(p) || /[\0\\]/.test(p))) return null;
  try {
    // The real path shows where links lead, so a link cannot point outside.
    const top = realpathSync(root), real = realpathSync(join(top, ...parts));
    const inside = relative(top, real).split(sep);
    if (inside[0] === ".." || inside.some(hidden)) return null;
    return { file: real, folder: statSync(real).isDirectory() };
  } catch { return null; }
}

/** Serve a folder as a plain web page. Returns null if it has no index.html. */
export function servePage(folder: string): ((req: IncomingMessage, res: ServerResponse) => void) | null {
  const place = places.find((p) => existsSync(join(folder, p, "index.html")) && findFile(folder, `/${p}/index.html`)?.folder === false);
  if (place === undefined) return null;
  const root = join(folder, place);
  return (req, res) => {
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("cache-control", "no-store");
    const refuse = (status: number, message: string) => void res.writeHead(status, { "content-type": text("plain") }).end(message);
    if (req.method !== "GET" && req.method !== "HEAD") return refuse(405, "This page can only be read.");
    const address = req.url ?? "/", [path, query] = address.split(/\?(.*)/s) as [string, string?];
    let found = findFile(root, path);
    if (found?.folder) {
      // Links inside a page only work if a folder's address ends with a slash. One leading slash, or it would name another site.
      if (!path.endsWith("/")) return void res.writeHead(302, { location: `/${path.replace(/^\/+/, "")}/${query ? `?${query}` : ""}` }).end();
      found = findFile(root, `${path}index.html`);
    }
    if (!found || found.folder) return refuse(404, "There is no file at this address.");
    const fd = openSync(found.file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK), info = fstatSync(fd);
    if (!info.isFile()) { closeSync(fd); return refuse(404, "There is no file at this address."); }
    res.writeHead(200, { "content-type": types[extname(found.file).toLowerCase()] ?? "application/octet-stream", "content-length": info.size });
    if (req.method === "HEAD") { closeSync(fd); return void res.end(); }
    pipeline(createReadStream("", { fd }), res, () => {});
  };
}
