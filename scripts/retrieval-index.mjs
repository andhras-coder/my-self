import { hkdfSync, randomUUID } from "node:crypto";
import { readJson } from "../workers/shared/access.ts";
import { responseTools } from "../workers/shared/http.ts";
import { limits } from "../packages/contracts/src/resources/index.ts";
import { spec } from "./model-spec.mjs";

export function retrievalIndex({ db, knowledge, key, seal, open, docs }) {
  const secret = hkdfSync("sha256", key, "", "owner/retrieval/v1", 32);
  const sql = (q) => db.prepare(q);
  // Keep an opaque tombstone for reindex prompts. Version changes remove all vectors immediately.
  db.exec(`CREATE TABLE IF NOT EXISTS vault.retrieval(
 id TEXT PRIMARY KEY,version TEXT,stamp TEXT,spec TEXT,updated INTEGER,count INTEGER,payload BLOB);
 CREATE TRIGGER IF NOT EXISTS vault.deindex_change AFTER INSERT ON knowledge BEGIN
 UPDATE retrieval SET payload=NULL,count=0,stamp=NULL WHERE id=NEW.id;
 END;
 CREATE TRIGGER IF NOT EXISTS vault.deindex_delete AFTER DELETE ON knowledge BEGIN
 DELETE FROM retrieval WHERE id=OLD.id;
 END;`);
  function usage() {
    const size = (t) =>
      sql("SELECT coalesce(sum(length(payload)),0) n FROM vault." + t).get().n;
    const extraction = sql(
      "SELECT coalesce(sum(max(bytes,coalesce((SELECT sum(length(data)) FROM vault.extraction WHERE job=p.id),0))),0) n FROM vault.processing p",
    ).get().n;
    const metadata = size("knowledge"),
      index = size("retrieval");
    return {
      extraction,
      metadata,
      index,
      total: metadata + index + extraction,
      limit: limits.derived,
    };
  }
  const row = (id) =>
    sql(
      "SELECT version,stamp,spec,updated,count,length(payload) bytes FROM vault.retrieval WHERE id=?",
    ).get(id);
  const current = (k, r) =>
    k &&
    knowledge.valid(k) &&
    r?.stamp &&
    r.version === k.version &&
    r.spec === spec;
  function describe(k) {
    const r = row(k.id),
      valid = knowledge.valid(k);
    return {
      id: k.id,
      title: k.title,
      category: k.category,
      source: k.source,
      origin: docs.get(k.source)?.title,
      reference: k.reference,
      classification: k.classification,
      revision: k.revision,
      version: k.version,
      locked: k.locked,
      updated: k.updated,
      state: !valid
        ? "Blocked"
        : current(k, r)
          ? "Indexed"
          : r
            ? "Reindex required"
            : "Not indexed",
      stamp: current(k, r) ? r.stamp : null,
      count: r?.count || 0,
      bytes: r?.bytes || 0,
      indexed: r?.updated,
    };
  }
  function pack(parts, k) {
    if (!Array.isArray(parts) || !parts.length || parts.length > 48) return;
    let end = 0,
      last = -1;
    const data = [];
    for (const p of parts) {
      if (
        !p ||
        ![p.start, p.end, p.tokens].every(Number.isInteger) ||
        p.tokens < 1 ||
        p.tokens > 450 ||
        p.start <= last ||
        p.start > end ||
        p.end <= end ||
        p.end > k.text.length ||
        typeof p.vector !== "string" ||
        p.vector.length !== 2048
      )
        return;
      const v = Buffer.from(p.vector, "base64");
      if (v.length !== 1536) return;
      let norm = 0;
      for (let i = 0; i < v.length; i += 4) norm += v.readFloatLE(i) ** 2;
      if (!Number.isFinite(norm) || Math.abs(norm - 1) > 0.002) return;
      data.push({
        start: p.start,
        end: p.end,
        tokens: p.tokens,
        vector: p.vector,
      });
      end = p.end;
      last = p.start;
    }
    if (end === k.text.length) return JSON.stringify(data);
  }
  const aad = (k, stamp) =>
    [spec, k.id, k.version, k.classification, stamp].join("/");
  async function handle(req, path, live) {
    const { headers, fail } = responseTools(),
      json = (x) => Response.json(x, { headers });
    const conflict = () => fail(409, "INDEX_CHANGED");
    const body = req.method === "POST" ? await readJson(req, 131072) : null;
    if (!live()) return fail(401, "AUTH_REQUIRED");
    if (path === "index" && req.method === "GET")
      return json({
        items: knowledge.latest().map(describe),
        usage: usage(),
        spec,
      });
    if (path === "index/validate" && req.method === "POST") {
      if (
        !Array.isArray(body?.refs) ||
        body.refs.length > 500 ||
        !body.refs.every((r) => {
          if (typeof r?.id !== "string") return false;
          const k = knowledge.get(r.id),
            v = row(r.id);
          return (
            current(k, v) && v.stamp === r.stamp && k.version === r.version
          );
        })
      )
        return conflict();
      return json({ valid: true });
    }
    const sourceOnly = req.method === "GET" && path.endsWith("/source");
    const id = (sourceOnly ? path.slice(0, -7) : path).match(
      /^index\/([a-f0-9-]{36})$/,
    )?.[1];
    const k = id && knowledge.get(id);
    if (!k || !knowledge.valid(k)) return conflict();
    const r = row(id);
    if (req.headers.get("if-match") !== '"' + k.version + '"')
      return conflict();
    if (req.method === "GET") {
      let parts = [];
      if (!sourceOnly && current(k, r)) {
        const blob = sql("SELECT payload FROM vault.retrieval WHERE id=?").get(
          id,
        );
        try {
          parts = JSON.parse(
            open(secret, aad(k, r.stamp), blob.payload).toString(),
          );
          if (!pack(parts, k)) throw Error();
        } catch {
          return fail(409, "CORRUPT_INDEX");
        }
      }
      return json({ text: k.text, parts, stamp: r?.stamp });
    }
    if (req.method === "DELETE") {
      sql("DELETE FROM vault.retrieval WHERE id=?").run(id);
      return json({ removed: true });
    }
    if (!body || body.spec !== spec || body.stamp !== (r?.stamp ?? null))
      return conflict();
    const data = pack(body.parts, k);
    if (!data) return fail(400, "INVALID_EMBEDDINGS");
    const stamp = randomUUID(),
      payload = seal(secret, aad(k, stamp), data);
    if (usage().total - (r?.bytes || 0) + payload.length > limits.derived)
      return fail(413, "DERIVED_LIMIT");
    sql("INSERT OR REPLACE INTO vault.retrieval VALUES(?,?,?,?,?,?,?)").run(
      id,
      k.version,
      stamp,
      spec,
      Date.now(),
      body.parts.length,
      payload,
    );
    return json(describe(k));
  }
  return { usage, handle };
}
