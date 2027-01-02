import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

const PORT = Number(process.env.DEMO_PORT ?? 5173);

// Only these files are served, so nothing else on disk can be requested.
const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/demo.js": ["demo.js", "text/javascript; charset=utf-8"],
  "/screenshot.js": ["../../packages/widget/dist/screenshot.js", "text/javascript; charset=utf-8"],
  "/widget.js": ["../../packages/widget/dist/widget.js", "text/javascript; charset=utf-8"],
};

createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  const file = Object.hasOwn(FILES, pathname) ? FILES[pathname] : undefined;
  if (!file) {
    response.writeHead(404).end("Not found");
    return;
  }
  try {
    const content = await readFile(new URL(file[0], import.meta.url));
    response.writeHead(200, { "Content-Type": file[1], "Cache-Control": "no-store" }).end(content);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end("Could not read the file");
  }
}).listen(PORT, process.env.HOST ?? "127.0.0.1", () => {
  console.log(`Demo site: http://localhost:${PORT}`);
});
