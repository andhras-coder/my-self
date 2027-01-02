import { readiness } from "../../shared/budgets.ts";
import { responseTools, digest } from "../../shared/http.ts";

// Short-lived, best-effort backoff avoids repeated database work in a hot isolate.
// The database remains authoritative across isolates.
const backoff = new Map<string, number>();
import { chat } from "./chat.ts";
export type Env = {
  OPENROUTER_API_KEY?: string;
  PUBLIC_FREE_MODEL?: string;
  PUBLIC_DB: D1Database;
  PUBLIC_ORIGIN: string;
  PUBLIC_RATE_LIMIT_HMAC_SECRET: string;
};
export default {
  async fetch(req: Request, env: Env) {
    const { headers, fail } = responseTools();
    const url = new URL(req.url);
    if (
      url.origin !== env.PUBLIC_ORIGIN ||
      !["status", "topics", "answers"].some(
        (name) => url.pathname === "/api/v1/public/" + name,
      ) ||
      url.search
    )
      return fail(404, "NOT_FOUND");
    if (req.method !== (url.pathname.endsWith("/answers") ? "POST" : "GET"))
      return fail(405, "METHOD_NOT_ALLOWED");
    if (
      (req.headers.has("origin") &&
        req.headers.get("origin") !== env.PUBLIC_ORIGIN) ||
      req.headers.get("sec-fetch-site") === "cross-site"
    )
      return fail(403, "FORBIDDEN");
    const db = env.PUBLIC_DB;
    try {
      if (
        !env.PUBLIC_RATE_LIMIT_HMAC_SECRET ||
        env.PUBLIC_RATE_LIMIT_HMAC_SECRET.length < 32
      )
        throw Error();
      const client = req.headers.get("cf-connecting-ip") ?? "local";
      const key = await digest(
        env.PUBLIC_RATE_LIMIT_HMAC_SECRET,
        "status:" + client,
      );
      const now = Date.now(),
        id = crypto.randomUUID();
      const bucket = btoa(String.fromCharCode(...new Uint8Array(key)));
      const until = backoff.get(bucket) ?? 0;
      if (until > now) {
        headers.set("Retry-After", String(Math.ceil((until - now) / 1000)));
        return fail(429, "RATE_LIMITED");
      }
      backoff.delete(bucket);
      const gate = await readiness(db);
      if (!gate) throw Error();
      const nextDay = Date.parse(gate.utc_day + "T00:00:00Z") + 86400000;
      if (gate.admitted_dynamic_requests >= 500) {
        headers.set(
          "Retry-After",
          String(Math.max(1, Math.ceil((nextDay - now) / 1000))),
        );
        if (backoff.size < 512)
          backoff.set(bucket, now + 1000 * Number(headers.get("Retry-After")));
        return fail(429, "RATE_LIMITED");
      }
      await db
        .prepare(
          "DELETE FROM public_leases WHERE id IN (SELECT id FROM public_leases WHERE created<=? LIMIT 32)",
        )
        .bind(now - 60000)
        .run();
      const lease = await db
        .prepare(
          `INSERT INTO public_leases SELECT ?,?,?,?,NULL
 WHERE (SELECT count(*) FROM public_leases WHERE client=? AND created>?)<10
 AND (SELECT count(*) FROM public_leases WHERE finished IS NULL AND expires>?)<4
 AND EXISTS(SELECT 1 FROM daily_budgets WHERE utc_day=date('now') AND budget_scope='PUBLIC' AND admitted_dynamic_requests<max_dynamic_requests)
 RETURNING id`,
        )
        .bind(id, key, now, now + 35000, key, now - 60000, now)
        .first();
      if (!lease) {
        await db
          .prepare(
            "UPDATE daily_budgets SET limited_windows=limited_windows+1 WHERE budget_scope='PUBLIC' AND utc_day=date('now')",
          )
          .run();
        const first = await db
          .prepare(
            "SELECT min(created) AS start FROM public_leases WHERE client=? AND created>?",
          )
          .bind(key, now - 60000)
          .first<{ start: number | null }>();
        headers.set(
          "Retry-After",
          String(
            first?.start
              ? Math.max(1, Math.ceil((first.start + 60000 - now) / 1000))
              : 10,
          ),
        );
        if (backoff.size < 512)
          backoff.set(bucket, now + 1000 * Number(headers.get("Retry-After")));
        return fail(429, "RATE_LIMITED");
      }
      try {
        const current = await readiness(db);
        // Local public excerpts consume dynamic requests, never Workers AI neurons.
        const available =
          !!current &&
          !current.manual_pause &&
          current.reason !== "BUDGET" &&
          current.reason !== "NO_LEDGER";
        if (url.pathname.endsWith("/status"))
          return Response.json({ available }, { headers });
        if (!available) return fail(503, "FEATURE_BLOCKED");
        return await chat(req, env, current.gate_revision);
      } finally {
        await db
          .prepare("UPDATE public_leases SET finished=? WHERE id=?")
          .bind(Date.now(), id)
          .run();
      }
    } catch {
      return fail(503, "FEATURE_BLOCKED");
    }
  },
};
