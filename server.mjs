import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const assets = new Map([
  ["/", ["src/index.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["src/styles.css", "text/css; charset=utf-8"]],
  ["/app.mjs", ["src/app.mjs", "text/javascript; charset=utf-8"]],
  ["/calendar.mjs", ["src/calendar.mjs", "text/javascript; charset=utf-8"]],
]);

const server = createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" });
    response.end();
    return;
  }

  const pathname = new URL(request.url, "http://localhost").pathname;
  const asset = assets.get(pathname);

  if (!asset) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }

  try {
    const body = await readFile(new URL(asset[0], import.meta.url));
    response.writeHead(200, {
      "Content-Type": asset[1],
      "X-Content-Type-Options": "nosniff",
    });
    response.end(request.method === "HEAD" ? undefined : body);
  } catch (error) {
    console.error(`Unable to serve ${pathname}:`, error);
    response.writeHead(500);
    response.end("Unable to load application file");
  }
});

const port = Number(process.env.PORT ?? 3000);
server.listen(port, "127.0.0.1", () => {
  console.log(`Calendar app available at http://127.0.0.1:${port}`);
});
