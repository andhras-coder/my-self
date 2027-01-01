import { resources, prepareDownload } from "./resources.ts";
import { ownerAccess, valid, clearCookie } from "./auth/session.ts";
import { verifyPassword, updatePassword } from "./auth/firebase.ts";
import { digest, responseTools, type Env } from "./auth/shared.ts";
import {
  attachment,
  describe,
  limit,
  match,
  readJson,
  type Policy,
} from "../../shared/access.ts";

type Grant = {
  grant_id: string;
  status: string;
  created_at: number;
  expires_at: number;
  label: ArrayBuffer;
};
const labels = new TextEncoder();
async function labelKey(env: Env) {
  if (!env.GRANT_LABEL_KEY || env.GRANT_LABEL_KEY.length < 32) throw Error();
  return crypto.subtle.importKey(
    "raw",
    await crypto.subtle.digest("SHA-256", labels.encode(env.GRANT_LABEL_KEY)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
async function seal(env: Env, id: string, name: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: labels.encode(id) },
    await labelKey(env),
    labels.encode(name),
  );
  return new Uint8Array([...iv, ...new Uint8Array(encrypted)]).buffer;
}
async function unseal(env: Env, g: Grant) {
  const bytes = new Uint8Array(g.label);
  return new TextDecoder().decode(
    await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: bytes.slice(0, 12),
        additionalData: labels.encode(g.grant_id),
      },
      await labelKey(env),
      bytes.slice(12),
    ),
  );
}

export const recoverySteps = [
  "Use a trusted device to sign in to the Google account that administers your Firebase project. If locked out, recover that Google account first.",
  "Verify the existing owner UID in Firebase Authentication. Pause owner access and invalidate all app sessions before resetting the password for that same account. Never create a replacement owner or send credentials to support.",
  "Use the verified registered inbox to complete the administrator-initiated reset. Review access, revoke outstanding sessions again and restore access only after verification. In local development, stopping the server clears all sessions and temporary links.",
];

export async function ownerRoutes(req: Request, env: Env) {
  const { fail, headers } = responseTools();
  const url = new URL(req.url),
    path = url.pathname.slice("/api/v1/owner/".length);
  const json = (data: unknown, status = 200) =>
    Response.json(data, { headers, status });
  const deny = () => fail(404, "RESOURCE_UNAVAILABLE");
  if (!url.pathname.startsWith("/api/v1/owner/") || url.search) return deny();
  if (path === "auth/recovery-policy" && req.method === "GET")
    return json({ steps: recoverySteps });
  const auth = await ownerAccess(req, env);
  if (auth instanceof Response) return auth;
  const db = env.CONTROL_DB;
  const check = () => [
    auth.hash,
    Date.now(),
    Date.now(),
    env.OWNER_FIREBASE_UID,
  ];
  const authorized = `EXISTS (SELECT 1 FROM owner_sessions WHERE ${valid})`;
  try {
    if (
      !(await db
        .prepare(`SELECT 1 FROM owner_sessions WHERE ${valid}`)
        .bind(...check())
        .first())
    )
      return fail(401, "AUTH_REQUIRED");
    if (
      env.VAULT &&
      /^(processing\/jobs|knowledge|approvals|index)(?:\/|$)/.test(path)
    )
      return await env.VAULT.handle(req, path, auth.hash);
    if (
      path.startsWith("resources/") ||
      path.startsWith("operations/") ||
      path.startsWith("processing/jobs")
    ) {
      return await resources(
        req,
        path,
        env,
        async () =>
          !!(await db
            .prepare(`SELECT 1 FROM owner_sessions WHERE ${valid}`)
            .bind(...check())
            .first()),
      );
    }
    if (path === "auth/password/change" && req.method === "POST") {
      const body = await readJson(req);
      if (
        !body ||
        typeof body.email !== "string" ||
        body.email.length > 254 ||
        typeof body.currentPassword !== "string" ||
        !body.currentPassword ||
        typeof body.newPassword !== "string" ||
        Array.from(body.newPassword).length < 15 ||
        body.newPassword.length > 128 ||
        body.currentPassword === body.newPassword
      )
        return fail(400, "INVALID_PASSWORD");
      if (
        !(await limit(
          db,
          await digest(env.OWNER_SESSION_HMAC_SECRET, "owner:password"),
          5,
        ))
      )
        return fail(429, "RATE_LIMITED");
      const proof = await verifyPassword(
        body.email,
        body.currentPassword,
        env.FIREBASE_PROJECT_ID,
        env.FIREBASE_API_KEY,
      );
      if (!proof || proof.uid !== env.OWNER_FIREBASE_UID)
        return fail(403, "INVALID_CREDENTIALS");
      // Invalidate sessions before the external mutation. Fence login during the change.
      const locked = await db
        .prepare(
          `UPDATE owner_accounts SET enabled=0,auth_epoch=auth_epoch+1,updated_at=?
 WHERE owner_id='owner' AND enabled=1 AND ${authorized} RETURNING auth_epoch`,
        )
        .bind(Date.now(), ...check())
        .first<{ auth_epoch: number }>();
      if (!locked) return fail(401, "AUTH_REQUIRED");
      headers.set("Set-Cookie", clearCookie);
      let changed = false;
      try {
        changed = await updatePassword(
          proof.idToken,
          body.newPassword,
          env.FIREBASE_API_KEY,
          proof.uid,
        );
      } finally {
        await db
          .prepare(
            "UPDATE owner_accounts SET enabled=1,updated_at=? WHERE owner_id='owner' AND auth_epoch=? AND firebase_uid=?",
          )
          .bind(Date.now(), locked.auth_epoch, proof.uid)
          .run();
      }
      return changed
        ? new Response(null, { status: 204, headers })
        : fail(409, "PASSWORD_CHANGE_UNCONFIRMED");
    }
    const catalog = env.RESOURCES;
    if (!catalog) return fail(503, "SERVICE_UNAVAILABLE");
    const generation = catalog.generation;
    if (
      env.VAULT &&
      /^(uploads|documents)(\/|$)/.test(path) &&
      !path.includes("/versions/")
    )
      return await env.VAULT.handle(req, path, auth.hash);
    if (path === "resources" && req.method === "GET") {
      const { results } = await db
        .prepare(
          `SELECT p.* FROM resource_policies p WHERE p.generation_id=? AND lifecycle='ACTIVE' AND parent_document_id IS NULL AND ${authorized} LIMIT 600`,
        )
        .bind(generation, ...check())
        .all<Policy>();
      return json(
        results.flatMap((p) => {
          const r = match(env, p);
          return r
            ? [
                {
                  ...describe(r),
                  private: p.classification === "PRIVATE",
                  eligible:
                    p.classification === "RESTRICTED" && !p.identity_locked,
                },
              ]
            : [];
        }),
      );
    }
    const doc = path.match(
      /^documents\/([\w-]+)\/versions\/([\w-]+)\/chunks\/(\d+)$/,
    );
    if (doc && req.method === "GET") {
      const authorizedDocument = async () => {
        const row = await db
          .prepare(
            `SELECT * FROM resource_policies WHERE generation_id=? AND resource_id=? AND current_version_id=?
 AND lifecycle='ACTIVE' AND resource_kind='DOCUMENT' AND ${authorized}`,
          )
          .bind(generation, doc[1], doc[2], ...check())
          .first<Policy>();
        return row && match(env, row);
      };
      const item = await authorizedDocument();
      if (!item) return deny();
      // Nothing is delivered until the owner and version are rechecked after queueing.
      const index = Number(doc[3]);
      const size = Math.min(
        262144,
        (item.size ?? item.bytes.length) - index * 262144,
      );
      if (!(size > 0)) return deny();
      const response = await prepareDownload(db, size, () =>
        attachment(item, headers, index),
      );
      return response.ok && !(await authorizedDocument()) ? deny() : response;
    }
    const grant = path.match(/^grants(?:\/([\w-]+))?$/);
    if (!grant) return deny();
    const id = grant[1];
    if (req.method === "DELETE" && id) {
      const row = await db
        .prepare(
          `UPDATE restricted_grants SET status='REVOKED',revoked_at=? WHERE grant_id=? AND generation_id=? AND owner_id='owner' AND ${authorized} RETURNING grant_id`,
        )
        .bind(Date.now(), id, generation, ...check())
        .first();
      if (!row) return deny();
      return new Response(null, { status: 204, headers });
    }
    if (req.method === "GET") {
      const before = req.headers.get("X-Before-Grant");
      const { results } = await db
        .prepare(
          `
        SELECT g.grant_id,g.status,g.created_at,g.expires_at,l.label,
          (SELECT json_group_array(json_object('resource_id',s.resource_id,'version_id',s.version_id,'action',s.action))
           FROM grant_scopes s WHERE s.grant_id=g.grant_id) AS scopes
        FROM restricted_grants g JOIN grant_labels l USING(grant_id)
        WHERE g.owner_id='owner' AND g.generation_id=? AND (? IS NULL OR g.grant_id=?)
        AND (? IS NULL OR g.rowid<(SELECT rowid FROM restricted_grants WHERE grant_id=?))
        AND ${authorized} ORDER BY g.rowid DESC LIMIT 26`,
        )
        .bind(generation, id ?? null, id ?? null, before, before, ...check())
        .all<Grant & { scopes: string }>();
      if (results.length > 25)
        headers.set("X-Before-Grant", results[24].grant_id);
      const items = await Promise.all(
        results.slice(0, 25).map(async (g) => {
          const scopes = JSON.parse(g.scopes) as {
            resource_id: string;
            version_id: string;
            action: string;
          }[];
          return {
            id: g.grant_id,
            name: await unseal(env, g),
            created: g.created_at,
            expires: g.expires_at,
            status:
              g.status === "REVOKED"
                ? "Revoked"
                : g.expires_at <= Date.now()
                  ? "Expired"
                  : "Active",
            resources: scopes.map((s) => ({
              name:
                catalog.items.find(
                  (r) => r.id === s.resource_id && r.version === s.version_id,
                )?.name ?? "Unavailable resource",
              action: s.action,
            })),
          };
        }),
      );
      return id ? (items.length ? json(items[0]) : deny()) : json(items);
    }
    if (req.method !== "POST" || id) return deny();
    const body = await readJson(req),
      now = Date.now(),
      requestId = req.headers.get("Idempotency-Key") ?? "";
    if (
      !body ||
      typeof body.name !== "string" ||
      !body.name.trim() ||
      body.name.length > 80 ||
      !Number.isSafeInteger(body.expires) ||
      body.expires <= now ||
      body.expires > now + 604800000 ||
      !Array.isArray(body.scopes) ||
      !body.scopes.length ||
      body.scopes.length > 25 ||
      !/^[\w-]{16,128}$/.test(requestId)
    )
      return fail(400, "INVALID_REQUEST");
    if (
      !env.SHARE_TOKEN_HMAC_SECRET ||
      env.SHARE_TOKEN_HMAC_SECRET.length < 32 ||
      !env.RESTRICTED_ORIGIN
    )
      return fail(503, "SERVICE_UNAVAILABLE");
    const grantId = crypto.randomUUID(),
      secret = crypto.randomUUID() + crypto.randomUUID();
    const hash = await digest(env.SHARE_TOKEN_HMAC_SECRET, secret),
      label = await seal(env, grantId, body.name.trim());
    const seen = new Set<string>();
    const scopes = [];
    for (const scope of body.scopes) {
      const r = catalog.items.find(
        (r) =>
          r.id === scope?.id &&
          r.version === scope.version &&
          r.revision === scope.revision,
      );
      if (
        !r ||
        seen.has(r.id) ||
        scope.action !==
          (r.kind === "DOCUMENT" ? "DOWNLOAD_ORIGINAL" : "VIEW_CONTENT")
      )
        return deny();
      seen.add(r.id);
      scopes.push(
        db
          .prepare("INSERT INTO grant_scopes VALUES(?,?,?,?,?,?)")
          .bind(grantId, generation, r.id, r.version, r.revision, scope.action),
      );
    }
    try {
      await db.batch([
        db
          .prepare(
            `INSERT INTO restricted_grants SELECT ?,?,'owner',?,1,'ACTIVE',?,?,NULL WHERE ${authorized}
`,
          )
          .bind(grantId, generation, hash, now, body.expires, ...check()),
        db
          .prepare("INSERT INTO grant_labels VALUES(?,?,?)")
          .bind(grantId, requestId, label),
        ...scopes,
      ]);
    } catch {
      return fail(409, "SCOPE_OR_REQUEST_CONFLICT");
    }
    return json(
      { id: grantId, url: env.RESTRICTED_ORIGIN + "/#" + secret },
      201,
    );
  } catch {
    return fail(503, "SERVICE_UNAVAILABLE");
  }
}
