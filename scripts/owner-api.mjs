import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { localControl } from "./local-control.mjs";
import worker from "../workers/owner/src/index.ts";

const origin = new URL(process.env.OWNER_ORIGIN);
if (
  origin.hostname !== "localhost" ||
  origin.protocol !== "http:" ||
  origin.origin !== process.env.OWNER_ORIGIN ||
  !origin.port ||
  process.env.APP_ENV !== "development"
) {
  throw new Error(
    "Local login requires APP_ENV=development and OWNER_ORIGIN=http://localhost:<port>",
  );
}

const env = {
  CONTROL_DB: localControl(process.env.OWNER_FIREBASE_UID).binding,
};
for (const name of [
  "OWNER_ORIGIN",
  "OWNER_FIREBASE_UID",
  "FIREBASE_PROJECT_ID",
  "FIREBASE_API_KEY",
  "OWNER_SESSION_HMAC_SECRET",
  "OWNER_CSRF_SECRET",
]) {
  if (!process.env[name]) throw new Error("Missing " + name);
  env[name] = process.env[name];
}

createServer(async (req, res) => {
  try {
    if (req.headers.host !== origin.host) return res.writeHead(403).end();
    if (req.method === "GET" && !req.url.startsWith("/api/")) {
      const file = req.url === "/" ? "index.html" : req.url.slice(1);
      const types = {
        html: "text/html; charset=utf-8",
        js: "text/javascript",
        css: "text/css",
        png: "image/png",
        woff2: "font/woff2",
      };
      if (!/^[a-z0-9_-]+\.(html|js|css|png|woff2)$/i.test(file))
        return res.writeHead(404).end();
      const bytes = await readFile(
        new URL("../apps/owner/dist/" + file, import.meta.url),
      ).catch(() => null);
      if (!bytes) return res.writeHead(404).end();
      res.writeHead(200, {
        "Content-Type": types[file.split(".")[1]],
        "Content-Security-Policy":
          "default-src 'self'; frame-ancestors 'none'; form-action 'none'; object-src 'none'; base-uri 'none'",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      });
      return res.end(bytes);
    }
    if (!req.url.startsWith("/api/v1/owner/auth/"))
      return res.writeHead(404).end();
    const headers = new Headers();
    for (const name of [
      "content-type",
      "origin",
      "cookie",
      "x-csrf-token",
      "sec-fetch-site",
    ]) {
      if (req.headers[name]) headers.set(name, req.headers[name]);
    }
    const request = new Request(origin.origin + req.url, {
      method: req.method,
      headers,
      ...(req.method === "POST" ? { body: req, duplex: "half" } : {}),
    });
    const result = await worker.fetch(request, env);
    res.writeHead(result.status, Object.fromEntries(result.headers));
    res.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    res.writeHead(400).end();
  }
}).listen(Number(origin.port), "127.0.0.1", () => {
  console.log(
    "Local owner API listening on " +
      origin.origin +
      " (Firebase sign-in, ephemeral sessions)",
  );
});
