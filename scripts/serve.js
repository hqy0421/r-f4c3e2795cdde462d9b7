import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const types = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"]
]);

export async function startLocal(port, folder = "build") {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError("Invalid local port");
  }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../" + folder);
  const manifest = JSON.parse(await readFile(resolve(root, "build-manifest.json"), "utf8"));
  const server = createServer(async (request, response) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Security-Policy",
      "default-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    if (!["GET", "HEAD"].includes(request.method)) {
      response.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    try {
      const path = new URL(request.url, "http://127.0.0.1").pathname;
      const name = path === "/" ? "index.html" : path.slice(1);
      const absolute = resolve(root, name);
      if (!Object.hasOwn(manifest, name) || !absolute.startsWith(root + sep)) {
        response.writeHead(404).end();
        return;
      }
      const body = await readFile(absolute);
      const extension = name.slice(name.lastIndexOf("."));
      response.writeHead(200, {
        "Content-Type": types.get(extension) ?? "application/octet-stream",
        "Content-Length": body.length
      });
      response.end(request.method === "HEAD" ? undefined : body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((complete, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", complete);
  });
  return {
    server,
    address: "http://127.0.0.1:" + server.address().port
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { address } = await startLocal(Number(process.argv[2] ?? "4173"));
  console.log("AssetGate listening at " + address);
}
