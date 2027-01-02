import { normalize } from "../apps/owner/src/knowledge/preprocess.ts";
import { hkdfSync, randomUUID } from "node:crypto";
import { readJson } from "../workers/shared/access.ts";
import { responseTools } from "../workers/shared/http.ts";
import { limits } from "../packages/contracts/src/resources/index.ts";
import { spec, dimensions } from "./model-spec.mjs";

const vectorBytes = dimensions * Float32Array.BYTES_PER_ELEMENT,
  encodedLength = 4 * Math.ceil(vectorBytes / 3);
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
      count: current(k, r) ? r.count : 0,
      bytes: r?.bytes || 0,
      indexed: current(k, r) ? r.updated : undefined,
      sourceRevision: k.sourceRevision,
      reusable:
        valid &&
        !r?.stamp &&
        r?.version === k.version &&
        r.spec === spec &&
        !!r.bytes,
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
        !["Section", "Paragraph", "Table"].includes(p.kind) ||
        !Number.isInteger(p.overlap) ||
        p.overlap < 0 ||
        p.overlap > 50 ||
        (p.start === end && p.overlap !== 0) ||
        (p.kind === "Table" && p.start !== end) ||
        typeof p.prefix !== "string" ||
        p.prefix.length > 3001 ||
        (p.prefix && !k.text.slice(0, p.start).includes(p.prefix)) ||
        !k.text.slice(end, p.end).trim() ||
        !k.text.slice(p.start, p.end).isWellFormed() ||
        p.tokens < 1 ||
        p.tokens > 450 ||
        p.start <= last ||
        p.start > end ||
        p.end <= end ||
        p.end > k.text.length ||
        typeof p.vector !== "string" ||
        p.vector.length !== encodedLength
      )
        return;
      const v = Buffer.from(p.vector, "base64");
      if (v.length !== vectorBytes || v.toString("base64") !== p.vector) return;
      let norm = 0;
      for (let i = 0; i < v.length; i += 4) norm += v.readFloatLE(i) ** 2;
      if (!Number.isFinite(norm) || Math.abs(norm - 1) > 0.002) return;
      data.push({
        start: p.start,
        end: p.end,
        tokens: p.tokens,
        kind: p.kind,
        prefix: p.prefix,
        overlap: p.overlap,
        vector: p.vector,
      });
      end = p.end;
      last = p.start;
    }
    if (end === k.text.length) return JSON.stringify(data);
  }
  const aad = (k, stamp) =>
    [spec, k.id, k.version, k.classification, stamp].join("/");
  function decrypt(k, stamp) {
    const blob = sql("SELECT payload FROM vault.retrieval WHERE id=?").get(
      k.id,
    );
    return JSON.parse(open(secret, aad(k, stamp), blob.payload).toString());
  }
  function replace(k, stamp, data, count, available = Infinity) {
    const payload = seal(secret, aad(k, stamp || "pending"), data);
    if (payload.length > available) return false;
    sql("INSERT OR REPLACE INTO vault.retrieval VALUES(?,?,?,?,?,?,?)").run(
      k.id,
      k.version,
      stamp,
      spec,
      Date.now(),
      count,
      payload,
    );
    return true;
  }
  // Called inside the knowledge edit transaction, before its invalidation trigger.
  // Pending passages cannot be retrieved as evidence. Only the same entry can reuse them.
  function beforeEdit(previous) {
    const r = row(previous.id);
    if (
      !r?.bytes ||
      r.version !== previous.version ||
      r.spec !== spec ||
      !knowledge.valid(previous)
    )
      return;
    const text = normalize(previous.text);
    let parts;
    try {
      parts = decrypt(previous, r.stamp || "pending");
      if (r.stamp && !pack(parts, { text })) return;
    } catch {
      return;
    }
    return (next) => {
      if (
        next.classification !== previous.classification ||
        !knowledge.valid(next) ||
        next.locked !== previous.locked
      )
        return;
      const updated = normalize(next.text);
      if (text === updated && r.stamp) {
        replace(next, randomUUID(), JSON.stringify(parts), parts.length);
        return;
      }
      const retained = [];
      for (const p of parts) {
        const passage = text.slice(p.start, p.end);
        const start = updated.indexOf(passage);
        if (start < 0 || !updated.slice(0, start).includes(p.prefix)) continue;
        retained.push({
          start,
          end: start + passage.length,
          prefix: p.prefix,
          vector: p.vector,
        });
      }
      if (retained.length) replace(next, null, JSON.stringify(retained), 0);
    };
  }
  async function handle(req, path, live) {
    const { headers, fail } = responseTools(),
      json = (x) => Response.json(x, { headers });
    const conflict = () => fail(409, "INDEX_CHANGED");
    const body =
      req.method === "POST"
        ? await readJson(
            req,
            Math.max(131072, 48 * (encodedLength + 10000) + 1024),
          )
        : null;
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
    const source = id && knowledge.get(id);
    const k = source && { ...source, text: normalize(source.text) };
    if (!k || !knowledge.valid(k)) return conflict();
    const r = row(id);
    if (req.headers.get("if-match") !== '"' + k.version + '"')
      return conflict();
    if (req.method === "GET") {
      let parts = [],
        reuse = [];
      if (
        !sourceOnly &&
        !r?.stamp &&
        r?.bytes &&
        r.version === k.version &&
        r.spec === spec
      ) {
        try {
          reuse = decrypt(k, "pending");
        } catch {
          reuse = [];
        }
      }
      if (!sourceOnly && current(k, r)) {
        try {
          parts = decrypt(k, r.stamp);
          if (parts.length !== r.count || !pack(parts, k)) throw Error();
        } catch {
          return fail(409, "CORRUPT_INDEX");
        }
      }
      return json({
        text: k.text,
        parts,
        reuse,
        stamp: current(k, r) ? r.stamp : null,
      });
    }
    if (req.method === "DELETE") {
      if (
        req.headers.get("x-index-stamp") !==
        (current(k, r) ? r.stamp : "pending")
      )
        return conflict();
      sql("DELETE FROM vault.retrieval WHERE id=?").run(id);
      return json({ removed: true });
    }
    if (
      !body ||
      body.spec !== spec ||
      body.stamp !== (current(k, r) ? r.stamp : null)
    )
      return conflict();
    const data = pack(body.parts, k);
    if (!data) return fail(400, "INVALID_EMBEDDINGS");
    const available = limits.derived - usage().total + (r?.bytes || 0);
    if (!replace(k, randomUUID(), data, body.parts.length, available))
      return fail(413, "DERIVED_LIMIT");
    return json(describe(k));
  }
  return { usage, handle, beforeEdit };
}
