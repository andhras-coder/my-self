import { digest, responseTools, type Env } from "./shared.ts";

const base = "/api/v1/owner/auth/";
const paths = ["session", "session/activity", "logout", "sessions/revoke-all"];
export const clearCookie =
  "__Host-mys_owner=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0";
const fields = "created_at,idle_expires_at,absolute_expires_at";
export const valid = `token_digest=? AND digest_key_version=1 AND revoked_at IS NULL
  AND idle_expires_at>? AND absolute_expires_at>? AND owner_id='owner'
  AND auth_epoch=(SELECT auth_epoch FROM owner_accounts
    WHERE owner_id='owner' AND enabled=1 AND firebase_uid=?)`;

type Dates = {
  created_at: number;
  idle_expires_at: number;
  absolute_expires_at: number;
};

export async function handleSession(req: Request, env: Env) {
  const { headers, fail } = responseTools();
  const url = new URL(req.url);
  const action = url.pathname.slice(base.length);
  if (!url.pathname.startsWith(base) || !paths.includes(action) || url.search)
    return fail(404, "NOT_FOUND");
  const read = action === "session";
  if (req.method !== (read ? "GET" : "POST"))
    return fail(405, "METHOD_NOT_ALLOWED");
  const access = await ownerAccess(req, env);
  if (access instanceof Response) return access;
  const { hash, now, args, csrfToken } = access;
  const db = env.CONTROL_DB;
  try {
    // Recheck validity in each write so a stale request cannot revive a revoked session.
    let row;
    if (read)
      row = await db
        .prepare(`SELECT ${fields} FROM owner_sessions WHERE ${valid}`)
        .bind(...args)
        .first<Dates>();
    else if (action === "session/activity")
      row = await db
        .prepare(
          `UPDATE owner_sessions
     SET last_seen_at=max(last_seen_at,?),idle_expires_at=min(absolute_expires_at,max(idle_expires_at,?))
     WHERE ${valid} RETURNING ${fields}`,
        )
        .bind(now, now + 1800000, ...args)
        .first<Dates>();
    else {
      const stmt =
        action === "logout"
          ? `UPDATE owner_sessions SET revoked_at=? WHERE ${valid} RETURNING owner_id`
          : `UPDATE owner_accounts SET auth_epoch=auth_epoch+1,updated_at=?
          WHERE owner_id='owner' AND EXISTS (SELECT 1 FROM owner_sessions WHERE ${valid}) RETURNING owner_id`;
      const changed = await db
        .prepare(stmt)
        .bind(now, ...args)
        .first();
      if (!changed) return fail(401, "AUTH_REQUIRED");
      headers.set("Set-Cookie", clearCookie);
      return new Response(null, { status: 204, headers });
    }
    if (!row) {
      const expired = await db
        .prepare(
          "SELECT 1 FROM owner_sessions WHERE token_digest=? AND (idle_expires_at<=? OR absolute_expires_at<=?)",
        )
        .bind(hash, now, now)
        .first();
      return fail(401, expired ? "SESSION_EXPIRED" : "SESSION_REVOKED");
    }
    return Response.json(
      {
        csrfToken,
        createdAt: new Date(row.created_at).toISOString(),
        idleExpiresAt: new Date(row.idle_expires_at).toISOString(),
        absoluteExpiresAt: new Date(row.absolute_expires_at).toISOString(),
      },
      { headers },
    );
  } catch {
    return fail(503, "SERVICE_UNAVAILABLE");
  }
}

export async function ownerAccess(req: Request, env: Env) {
  const url = new URL(req.url),
    read = req.method === "GET";
  const { fail } = responseTools();
  const origin = req.headers.get("Origin");
  if (
    url.origin !== env.OWNER_ORIGIN ||
    (url.protocol !== "https:" && url.hostname !== "localhost") ||
    ((!read || origin !== null) && origin !== url.origin) ||
    ["cross-site", "same-site"].includes(
      req.headers.get("Sec-Fetch-Site") ?? "",
    )
  )
    return fail(403, "FORBIDDEN");
  const token = req.headers
    .get("Cookie")
    ?.match(/(?:^|;\s*)__Host-mys_owner=([a-f0-9-]{72})(?:;|$)/)?.[1];
  if (!token) return fail(401, "AUTH_REQUIRED");
  try {
    const db = env.CONTROL_DB;
    const secret = env.OWNER_SESSION_HMAC_SECRET;
    const csrf = env.OWNER_CSRF_SECRET;
    if (
      !env.OWNER_FIREBASE_UID ||
      secret.length < 32 ||
      csrf.length < 32 ||
      secret === csrf
    )
      return fail(503, "SERVICE_UNAVAILABLE");
    const csrfBytes = await digest(csrf, token);
    const csrfToken = btoa(String.fromCharCode(...new Uint8Array(csrfBytes)));
    if (!read) {
      const value = req.headers.get("X-CSRF-Token");
      if (!value || !/^[A-Za-z0-9+/]{43}=$/.test(value))
        return fail(403, "CSRF_INVALID");
      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(csrf),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["verify"],
      );
      if (
        !(await crypto.subtle.verify(
          "HMAC",
          key,
          Uint8Array.from(atob(value), (c) => c.charCodeAt(0)),
          new TextEncoder().encode(token),
        ))
      )
        return fail(403, "CSRF_INVALID");
    }
    const hash = await digest(secret, "session:" + token);
    const now = Date.now();
    const args = [hash, now, now, env.OWNER_FIREBASE_UID];
    return { hash, now, args, csrfToken };
  } catch {
    return fail(503, "SERVICE_UNAVAILABLE");
  }
}
