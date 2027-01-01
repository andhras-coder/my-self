import { authenticate } from "./auth/firebase.ts";

interface Env {
  CONTROL_DB: D1Database;
  OWNER_ORIGIN: string;
  OWNER_FIREBASE_UID: string;
  FIREBASE_PROJECT_ID: string;
  FIREBASE_API_KEY: string;
  OWNER_SESSION_HMAC_SECRET: string;
  OWNER_CSRF_SECRET: string;
}

async function digest(secret: string, value: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", key, encoder.encode(value));
}

export async function login(req: Request, env: Env, verify = authenticate) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "X-Request-ID": crypto.randomUUID(),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  function fail(status: number, code: string) {
    headers.set("Content-Type", "application/problem+json");
    const titles: Record<number, string> = {
      400: "Bad Request",
      401: "Unauthorized",
      403: "Forbidden",
      404: "Not Found",
      405: "Method Not Allowed",
      413: "Content Too Large",
      415: "Unsupported Media Type",
      429: "Too Many Requests",
      503: "Service Unavailable",
    };
    return Response.json(
      { type: "about:blank", title: titles[status], status, code },
      { status, headers },
    );
  }
  const url = new URL(req.url);
  if (url.pathname !== "/api/v1/owner/auth/login" || url.search)
    return fail(404, "NOT_FOUND");
  if (req.method !== "POST") return fail(405, "METHOD_NOT_ALLOWED");
  if (
    url.origin !== env.OWNER_ORIGIN ||
    req.headers.get("Origin") !== url.origin ||
    (url.protocol !== "https:" && url.hostname !== "localhost")
  )
    return fail(403, "FORBIDDEN");
  if (
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
      req.headers.get("Content-Type") ?? "",
    )
  )
    return fail(415, "UNSUPPORTED_MEDIA_TYPE");
  let body;
  try {
    const reader = req.body?.getReader();
    if (!reader) return fail(400, "INVALID_REQUEST");
    const buffer = new Uint8Array(8192);
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > buffer.length) {
        void reader.cancel();
        return fail(413, "PAYLOAD_TOO_LARGE");
      }
      buffer.set(value, size);
      size += value.length;
    }
    body = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        buffer.subarray(0, size),
      ),
    );
    if (
      Object.keys(body).sort().join(",") !== "email,password" ||
      typeof body.email !== "string" ||
      !/^[^\s@]+@[^\s@]+$/.test(body.email) ||
      body.email.length > 254 ||
      typeof body.password !== "string" ||
      !body.password ||
      body.password.length > 4096
    )
      return fail(400, "INVALID_REQUEST");
  } catch {
    return fail(400, "INVALID_REQUEST");
  }

  const {
    CONTROL_DB: db,
    OWNER_SESSION_HMAC_SECRET: secret,
    OWNER_CSRF_SECRET: csrf,
  } = env;
  try {
    if (
      !env.FIREBASE_PROJECT_ID ||
      !env.FIREBASE_API_KEY ||
      !env.OWNER_FIREBASE_UID ||
      !secret ||
      !csrf ||
      secret.length < 32 ||
      csrf.length < 32 ||
      secret === csrf
    )
      return fail(503, "SERVICE_UNAVAILABLE");
    const start = Math.floor(Date.now() / 60000) * 60000;
    const bucket = await digest(
      secret,
      "login:" + (req.headers.get("CF-Connecting-IP") || "local"),
    );
    await db
      .prepare(
        `DELETE FROM login_buckets WHERE rowid IN
      (SELECT rowid FROM login_buckets WHERE expires_at <= ? LIMIT 16)`,
      )
      .bind(start)
      .run();
    const admitted = await db
      .prepare(
        `INSERT INTO login_buckets(bucket_digest,window_start,attempts,expires_at)
      VALUES(?,?,1,?) ON CONFLICT(bucket_digest,window_start) DO UPDATE SET attempts=attempts+1
      WHERE attempts < 5 RETURNING attempts`,
      )
      .bind(bucket, start, start + 3600000)
      .first();
    if (!admitted) {
      headers.set(
        "Retry-After",
        String(Math.max(1, Math.ceil((start + 60000 - Date.now()) / 1000))),
      );
      return fail(429, "RATE_LIMITED");
    }
    const uid = await verify(
      body.email,
      body.password,
      env.FIREBASE_PROJECT_ID,
      env.FIREBASE_API_KEY,
    );
    if (!uid || uid !== env.OWNER_FIREBASE_UID)
      return fail(401, "INVALID_CREDENTIALS");
    const token = crypto.randomUUID() + crypto.randomUUID();
    const now = Date.now();
    const idle = now + 1800000,
      absolute = now + 28800000;
    const tokenDigest = await digest(secret, "session:" + token);
    const csrfToken = btoa(
      String.fromCharCode(...new Uint8Array(await digest(csrf, token))),
    );
    const session = await db
      .prepare(
        `INSERT INTO owner_sessions
      (session_id,owner_id,token_digest,digest_key_version,auth_epoch,created_at,last_seen_at,idle_expires_at,absolute_expires_at)
      SELECT ?,owner_id,?,1,auth_epoch,?,?,?,? FROM owner_accounts
      WHERE owner_id='owner' AND firebase_uid=? AND enabled=1 RETURNING session_id`,
      )
      .bind(crypto.randomUUID(), tokenDigest, now, now, idle, absolute, uid)
      .first();
    if (!session) return fail(401, "INVALID_CREDENTIALS");
    headers.set(
      "Set-Cookie",
      "__Host-mys_owner=" +
        token +
        "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800",
    );
    return Response.json(
      {
        csrfToken,
        idleExpiresAt: new Date(idle).toISOString(),
        absoluteExpiresAt: new Date(absolute).toISOString(),
      },
      { headers },
    );
  } catch {
    return fail(503, "SERVICE_UNAVAILABLE");
  }
}

export default {
  fetch(req: Request, env: Env) {
    return login(req, env);
  },
};
