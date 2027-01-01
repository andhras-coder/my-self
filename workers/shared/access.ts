export type Resource = {
  id: string;
  version: string;
  name: string;
  kind: "DOCUMENT" | "KNOWLEDGE";
  bytes: Uint8Array;
  size?: number;
  sha256?: string;
  chunk?: (index: number) => Uint8Array;
  revision: number;
};
export interface GrantEnv {
  CONTROL_DB: D1Database;
  RESTRICTED_ORIGIN: string;
  SHARE_TOKEN_HMAC_SECRET: string;
  RESOURCES?: { generation: string; items: Resource[] };
}

export const shareable = `p.classification='RESTRICTED' AND p.lifecycle='ACTIVE' AND p.identity_locked=0 AND p.parent_document_id IS NULL`;
export const scopeJoin = `JOIN grant_scopes s ON g.grant_id=s.grant_id AND g.generation_id=s.generation_id
 JOIN resource_policies p ON p.generation_id=s.generation_id AND p.resource_id=s.resource_id
 AND s.version_id=p.current_version_id AND s.policy_revision=p.policy_revision
 AND ((p.resource_kind='DOCUMENT' AND s.action='DOWNLOAD_ORIGINAL') OR
 (p.resource_kind='KNOWLEDGE' AND s.action='VIEW_CONTENT')) AND ${shareable}`;

export function describe(r: Resource) {
  return {
    id: r.id,
    version: r.version,
    revision: r.revision,
    name: r.name,
    kind: r.kind,
    size: r.size ?? r.bytes.length,
    sha256: r.sha256,
  };
}
export function match(
  env: GrantEnv,
  row: {
    resource_id: string;
    current_version_id: string;
    policy_revision: number;
    resource_kind: string;
  },
) {
  return env.RESOURCES?.items.find(
    (r) =>
      r.id === row.resource_id &&
      r.version === row.current_version_id &&
      r.revision === row.policy_revision &&
      r.kind === row.resource_kind,
  );
}

export async function readJson(req: Request, maxBytes = 16384) {
  if (
    req.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json" ||
    !req.body
  )
    return null;
  const reader = req.body.getReader(),
    buffer = new Uint8Array(maxBytes);
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.length > buffer.length) {
        void reader.cancel();
        return null;
      }
      buffer.set(value, size);
      size += value.length;
    }
    const data = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        buffer.subarray(0, size),
      ),
    );
    return data && typeof data === "object" && !Array.isArray(data)
      ? data
      : null;
  } catch {
    return null;
  }
}

export async function limit(db: D1Database, key: ArrayBuffer, max: number) {
  const start = Math.floor(Date.now() / 60000) * 60000;
  await db
    .prepare(
      "DELETE FROM login_buckets WHERE rowid IN (SELECT rowid FROM login_buckets WHERE expires_at<=? LIMIT 16)",
    )
    .bind(start)
    .run();
  return db
    .prepare(
      `INSERT INTO login_buckets(bucket_digest,window_start,attempts,expires_at) VALUES(?,?,1,?)
 ON CONFLICT(bucket_digest,window_start) DO UPDATE SET attempts=attempts+1 WHERE attempts<? RETURNING attempts`,
    )
    .bind(key, start, start + 3600000, max)
    .first();
}
export function attachment(r: Resource, headers: Headers, index = 0) {
  const bytes = r.chunk ? r.chunk(index) : r.bytes;
  if (!r.chunk && index !== 0) return new Response(null, { status: 404 });
  headers.set("Content-Type", "application/octet-stream");
  headers.set(
    "Content-Disposition",
    "attachment; filename*=UTF-8''" + encodeURIComponent(r.name),
  );
  headers.set("Content-Length", String(bytes.length));
  return new Response(new Uint8Array(bytes), { headers });
}

export type Policy = {
  resource_id: string;
  current_version_id: string;
  policy_revision: number;
  resource_kind: string;
  classification: string;
  identity_locked: number;
};
