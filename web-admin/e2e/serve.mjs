// Servidor estático mínimo para probar el export real (out/), igual que Firebase Hosting:
// rutas con barra final y index.html. Solo escucha en 127.0.0.1.
import {createServer} from "node:http";
import {readFile, stat} from "node:fs/promises";
import {extname, join, normalize, resolve} from "node:path";

const root = resolve(process.argv[2] || "out");
// Mismos encabezados que firebase.json (CSP incluida), para detectar en la prueba lo que
// Hosting bloquearía. Solo se agregan los puertos locales de los emuladores.
const hosting = JSON.parse(await readFile(new URL("../../firebase.json", import.meta.url), "utf8")).hosting;
const securityHeaders = Object.fromEntries((hosting.headers.find((rule) => rule.source === "**")?.headers || []).map(({key, value}) => [
  key,
  key === "Content-Security-Policy" ? value.replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*") : value,
]));
const port = Number(process.env.PORT || 3000);
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

async function resolveFile(urlPath) {
  const clean = normalize(decodeURIComponent(urlPath.split("?")[0])).replace(/^([/\\])+/, "");
  const target = join(root, clean);
  if (!target.startsWith(root)) return null;
  try {
    const info = await stat(target);
    if (info.isDirectory()) return join(target, "index.html");
    return target;
  } catch {
    return null;
  }
}

createServer(async (request, response) => {
  const file = (await resolveFile(request.url || "/")) || join(root, "404.html");
  try {
    const body = await readFile(file);
    response.writeHead(file.endsWith("404.html") ? 404 : 200, {...securityHeaders, "Content-Type": types[extname(file)] || "application/octet-stream"});
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end("No encontrado");
  }
}).listen(port, "127.0.0.1", () => console.log(`Panel estático en http://127.0.0.1:${port}`));
