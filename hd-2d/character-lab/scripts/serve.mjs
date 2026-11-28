import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

const root = resolve(import.meta.dirname, "../dist");
const portText = process.env.PORT ?? "4312";
if (!/^\d+$/.test(portText) || Number(portText) < 1 || Number(portText) > 65535) throw new Error("PORT must be an integer from 1 to 65535");
createServer(async (request, response) => {
  try {
    const decoded = decodeURIComponent((request.url ?? "/").split("?")[0]);
    const relative = decoded === "/" ? "character-shared.html" : decoded.replace(/^\/+/, "");
    const file = resolve(root, relative);
    if (!file.startsWith(`${root}${sep}`) || extname(file) !== ".html") return response.writeHead(400).end("bad path");
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(await readFile(file));
  } catch (error) { response.writeHead(error instanceof URIError ? 400 : 404).end(error instanceof URIError ? "bad path" : "not found"); }
}).listen(Number(portText), "127.0.0.1", () => console.log(`http://127.0.0.1:${portText}/character-shared.html`));
