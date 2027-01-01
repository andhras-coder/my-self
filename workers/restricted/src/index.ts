import { digest, responseTools } from "../../shared/http.ts";
import {
  attachment,
  describe,
  limit,
  match,
  readJson,
  scopeJoin,
  type GrantEnv,
  type Policy,
} from "../../shared/access.ts";

interface RestrictedEnv extends GrantEnv {
  RESTRICTED_SESSION_HMAC_SECRET: string;
  RESTRICTED_CSRF_SECRET: string;
}
const base = "/api/v1/restricted/";
const cookie = "__Host-mys_grant";
const attributes = "; Path=/; Secure; HttpOnly; SameSite=Strict";
const active = `g.status='ACTIVE' AND g.expires_at>? AND g.generation_id=?`;
const authenticated = `a.session_digest=? AND a.revoked_at IS NULL AND a.expires_at>? AND ${active}`;
const join =
  " FROM grant_sessions a JOIN restricted_grants g ON g.grant_id=a.grant_id ";
type Grant = { grant_id: string; status: string; expires_at: number };
export default {
  async fetch(req: Request, env: RestrictedEnv) {
    const { headers, fail } = responseTools();
    const url = new URL(req.url),
      origin = req.headers.get("Origin"),
      read = req.method === "GET";
    const unavailable = () => fail(404, "RESOURCE_UNAVAILABLE");
    if (!url.pathname.startsWith(base) || url.search) return unavailable();
    if (
      url.origin !== env.RESTRICTED_ORIGIN ||
      (url.protocol !== "https:" && url.hostname !== "127.0.0.1") ||
      ((!read || origin !== null) && origin !== url.origin) ||
      ["same-site", "cross-site"].includes(
        req.headers.get("Sec-Fetch-Site") ?? "",
      )
    )
      return fail(403, "ORIGIN_DENIED");
    const path = url.pathname.slice(base.length);
    const db = env.CONTROL_DB,
      secret = env.RESTRICTED_SESSION_HMAC_SECRET,
      csrf = env.RESTRICTED_CSRF_SECRET;
    const generation = env.RESOURCES?.generation;
    if (
      !generation ||
      [secret, csrf, env.SHARE_TOKEN_HMAC_SECRET].some(
        (k) => !k || k.length < 32,
      ) ||
      new Set([secret, csrf, env.SHARE_TOKEN_HMAC_SECRET]).size !== 3
    )
      return fail(503, "SERVICE_UNAVAILABLE");
    const json = (data: unknown) => Response.json(data, { headers });
    const reason = (g: Grant | null) =>
      g?.status === "REVOKED"
        ? fail(403, "LINK_REVOKED")
        : g && g.expires_at <= Date.now()
          ? fail(403, "LINK_EXPIRED")
          : unavailable();
    const csrfFor = async (token: string) =>
      btoa(String.fromCharCode(...new Uint8Array(await digest(csrf, token))));
    try {
      if (path === "auth/redeem" && req.method === "POST") {
        headers.set("Set-Cookie", cookie + "=" + attributes + "; Max-Age=0");
        if (
          !(await limit(
            db,
            await digest(
              secret,
              "redeem:" + (req.headers.get("cf-connecting-ip") || "local"),
            ),
            20,
          ))
        )
          return fail(429, "RATE_LIMITED");
        const body = await readJson(req);
        if (
          !body ||
          typeof body.secret !== "string" ||
          !/^[a-f0-9-]{72}$/.test(body.secret)
        )
          return unavailable();
        const hash = await digest(env.SHARE_TOKEN_HMAC_SECRET, body.secret);
        const grant = await db
          .prepare(
            "SELECT grant_id,status,expires_at FROM restricted_grants WHERE token_digest=? AND generation_id=?",
          )
          .bind(hash, generation)
          .first<Grant>();
        if (
          !grant ||
          grant.status !== "ACTIVE" ||
          grant.expires_at <= Date.now()
        )
          return reason(grant);
        const token = crypto.randomUUID() + crypto.randomUUID(),
          sd = await digest(secret, token);
        const now = Date.now(),
          expires = Math.min(now + 1800000, grant.expires_at);
        const session = await db
          .prepare(
            `INSERT INTO grant_sessions
 SELECT ?,grant_id,?,1,?,?,NULL FROM restricted_grants g WHERE g.grant_id=? AND ${active} RETURNING expires_at`,
          )
          .bind(
            crypto.randomUUID(),
            sd,
            now,
            expires,
            grant.grant_id,
            now,
            generation,
          )
          .first();
        if (!session) return unavailable();
        headers.set(
          "Set-Cookie",
          cookie + "=" + token + attributes + "; Max-Age=1800",
        );
        return json({ expires, csrfToken: await csrfFor(token) });
      }
      const token = req.headers
        .get("Cookie")
        ?.match(/(?:^|;\s*)__Host-mys_grant=([a-f0-9-]{72})(?:;|$)/)?.[1];
      if (!token) return unavailable();
      const sd = await digest(secret, token);
      if (path === "auth/logout" && req.method === "POST") {
        if (req.headers.get("X-CSRF-Token") !== (await csrfFor(token)))
          return fail(403, "CSRF_INVALID");
        await db
          .prepare(
            "UPDATE grant_sessions SET revoked_at=? WHERE session_digest=?",
          )
          .bind(Date.now(), sd)
          .run();
        headers.set("Set-Cookie", cookie + "=" + attributes + "; Max-Age=0");
        return new Response(null, { status: 204, headers });
      }
      if (!read) return unavailable();
      const grant = await db
        .prepare(
          "SELECT g.status,g.expires_at,g.grant_id,a.expires_at AS until FROM grant_sessions a JOIN restricted_grants g USING(grant_id) WHERE a.session_digest=? AND a.revoked_at IS NULL AND g.generation_id=?",
        )
        .bind(sd, generation)
        .first<Grant & { until: number }>();
      if (!grant || grant.status !== "ACTIVE" || grant.expires_at <= Date.now())
        return reason(grant);
      if (grant.until <= Date.now()) return fail(401, "SESSION_EXPIRED");
      const info = {
        expires: grant.expires_at,
        until: grant.until,
        csrfToken: await csrfFor(token),
      };
      if (path === "auth/session") return json(info);
      const doc = path.match(
        /^documents\/([\w-]+)\/versions\/([\w-]+)\/chunks\/(\d+)$/,
      );
      if (!doc && path !== "resources") return unavailable();
      const now = Date.now();
      const { results } = await db
        .prepare(
          `SELECT p.* ${join} ${scopeJoin} WHERE ${authenticated}
 ${doc ? "AND p.resource_id=? AND p.current_version_id=? AND s.action='DOWNLOAD_ORIGINAL'" : ""} LIMIT 25`,
        )
        .bind(sd, now, now, generation, ...(doc ? [doc[1], doc[2]] : []))
        .all<Policy>();
      const items = results.flatMap((p) => {
        const r = match(env, p);
        return r ? [r] : [];
      });
      if (!items.length) return unavailable();
      if (doc) return attachment(items[0], headers, Number(doc[3]));
      return json({
        ...info,
        items: items.map((r) => ({
          ...describe(r),
          text:
            r.kind === "KNOWLEDGE"
              ? new TextDecoder().decode(r.bytes)
              : undefined,
        })),
      });
    } catch {
      return fail(503, "SERVICE_UNAVAILABLE");
    }
  },
};
