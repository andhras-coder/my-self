import { localVault } from "./local-vault.mjs";
import publicWorker from "../workers/public/src/index.ts";
import { assets, assetRoot } from "./model-spec.mjs";
import restricted from "../workers/restricted/src/index.ts";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { localControl, localPublic } from "./local-control.mjs";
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

const { db, binding } = localControl(process.env.OWNER_FIREBASE_UID);
const catalog = { generation: crypto.randomUUID(), items: [] };
const publicDB = localPublic();
let vault;
try {
  vault = localVault(db, catalog, publicDB.replaceFacts);
} catch (error) {
  if (error.errcode !== 5) throw error;
  db.close();
  console.error(
    "The local vault is in use. If MySelf is already running, open " +
      origin.origin +
      " or stop the existing server with Ctrl+C before restarting.",
  );
  process.exit(1);
}
const env = {
  RESOURCES: catalog,
  VAULT: vault,
  CONTROL_DB: binding,
  PUBLIC_DB: publicDB,
  LOCAL_SAMPLES: true,
};
for (const name of [
  "OWNER_ORIGIN",
  "RESTRICTED_ORIGIN",
  "RESTRICTED_CSRF_SECRET",
  "RESTRICTED_SESSION_HMAC_SECRET",
  "SHARE_TOKEN_HMAC_SECRET",
  "GRANT_LABEL_KEY",
  "OWNER_FIREBASE_UID",
  "FIREBASE_PROJECT_ID",
  "FIREBASE_API_KEY",
  "OWNER_SESSION_HMAC_SECRET",
  "OWNER_CSRF_SECRET",
]) {
  if (!process.env[name]) throw new Error("Missing " + name);
  env[name] = process.env[name];
}

const visitor = new URL(env.RESTRICTED_ORIGIN);
if (
  visitor.protocol !== "http:" ||
  visitor.hostname !== "127.0.0.1" ||
  !visitor.port ||
  visitor.origin !== env.RESTRICTED_ORIGIN ||
  visitor.port === origin.port
)
  throw Error(
    "Set RESTRICTED_ORIGIN to http://127.0.0.1:5174 on a separate port",
  );
function start(origin, app, worker, env) {
  createServer(async (req, res) => {
    try {
      if (req.headers.host !== origin.host) return res.writeHead(403).end();
      if (req.method === "GET" && !req.url.startsWith("/api/")) {
        const file = req.url === "/" ? "index.html" : req.url.slice(1);
        const types = {
          html: "text/html; charset=utf-8",
          js: "text/javascript",
          mjs: "text/javascript",
          wasm: "application/wasm",
          json: "application/json",
          onnx: "application/octet-stream",
          gz: "application/octet-stream",
          css: "text/css",
          png: "image/png",
          woff2: "font/woff2",
        };
        if (
          !/^[a-z0-9_-]+\.(html|js|mjs|css|png|woff2)$/i.test(file) &&
          !["eng.traineddata.gz", "tel.traineddata.gz"].includes(file) &&
          !(
            app === "owner" &&
            ([
              "ort-wasm-simd-threaded.jsep.mjs",
              "ort-wasm-simd-threaded.jsep.wasm",
            ].includes(file) ||
              (file.startsWith(assetRoot) &&
                Object.hasOwn(assets, file.slice(assetRoot.length))))
          )
        )
          return res.writeHead(404).end();
        const bytes = await readFile(
          new URL("../apps/" + app + "/dist/" + file, import.meta.url),
        ).catch(() => null);
        if (!bytes) return res.writeHead(404).end();
        res.writeHead(200, {
          "Content-Type": types[file.split(".").at(-1)],
          "Content-Security-Policy":
            (app === "owner" ? "script-src 'self' 'wasm-unsafe-eval'; " : "") +
            "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; form-action 'none'; object-src 'none'; base-uri 'none'",
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
        });
        return res.end(bytes);
      }
      if (!req.url.startsWith("/api/v1/" + app + "/"))
        return res.writeHead(404).end();
      const headers = new Headers();
      for (const name of [
        "content-type",
        "origin",
        "cookie",
        "x-csrf-token",
        "idempotency-key",
        "x-before-grant",
        "if-match",
        "x-chunk-sha256",
        "sec-fetch-site",
      ]) {
        if (req.headers[name]) headers.set(name, req.headers[name]);
      }
      const request = new Request(origin.origin + req.url, {
        method: req.method,
        headers,
        ...(["POST", "PATCH", "PUT"].includes(req.method)
          ? { body: req, duplex: "half" }
          : {}),
      });
      const result = await worker.fetch(request, env);
      res.writeHead(result.status, Object.fromEntries(result.headers));
      res.end(Buffer.from(await result.arrayBuffer()));
    } catch {
      res.writeHead(400).end();
    }
  })
    .on("error", (err) => {
      console.error(
        err.code === "EADDRINUSE"
          ? "Port " +
              origin.port +
              " is in use. Stop the earlier server with Ctrl+C and restart npm run dev:owner."
          : err.message,
      );
      process.exit(1);
    })
    .listen(
      Number(origin.port),
      app === "public" ? "127.0.0.2" : "127.0.0.1",
      () => {
        console.log(
          "Local " +
            app +
            " app listening on " +
            origin.origin +
            " (local vault, temporary sessions)",
        );
      },
    );
}
const publicOrigin = new URL(
  process.env.PUBLIC_ORIGIN || "http://127.0.0.2:5175",
);
if (
  publicOrigin.hostname !== "127.0.0.2" ||
  publicOrigin.protocol !== "http:" ||
  !publicOrigin.port
)
  throw Error("Use an isolated local public origin on 127.0.0.2");
start(publicOrigin, "public", publicWorker, {
  PUBLIC_DB: { ...publicDB },
 OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
 PUBLIC_FREE_MODEL: process.env.PUBLIC_FREE_MODEL,
  PUBLIC_ORIGIN: publicOrigin.origin,
  PUBLIC_RATE_LIMIT_HMAC_SECRET: process.env.PUBLIC_RATE_LIMIT_HMAC_SECRET,
});
start(origin, "owner", worker, env);
start(visitor, "restricted", restricted, {
  CONTROL_DB: binding,
  RESOURCES: {
    generation: catalog.generation,
    get items() {
      return catalog.items.filter((r) => !r.locked);
    },
  },
  RESTRICTED_ORIGIN: visitor.origin,
  RESTRICTED_SESSION_HMAC_SECRET: env.RESTRICTED_SESSION_HMAC_SECRET,
  RESTRICTED_CSRF_SECRET: env.RESTRICTED_CSRF_SECRET,
  SHARE_TOKEN_HMAC_SECRET: env.SHARE_TOKEN_HMAC_SECRET,
});
