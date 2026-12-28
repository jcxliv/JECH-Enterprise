// Runs inside the sandbox: serves a plain website to the browser next to it.
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";

const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".woff2": "font/woff2", ".csv": "text/csv", ".wasm": "application/wasm" };
const places = ["", "public", "dist", "build", "docs", "www", "site"], root = resolve(places.find((p) => existsSync(join(p, "index.html"))) ?? "");

createServer((req, res) => {
  try {
    let file = join(root, decodeURIComponent(req.url.split("?")[0]));
    if (file !== root && !file.startsWith(root + sep)) throw new Error("outside");
    if (statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) throw new Error("missing");
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404).end("not found"); }
}).listen(Number(process.env.PORT), "127.0.0.1");
