// Local development adapter. No raw filenames, keys or document bytes in SQLite.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
  hkdfSync,
} from "node:crypto";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { processingJobs } from "./processing-jobs.mjs";
import { knowledgeStore } from "./knowledge.mjs";
import { retrievalIndex } from "./retrieval-index.mjs";
import { valid } from "../workers/owner/src/auth/session.ts";
import { readJson } from "../workers/shared/access.ts";
import { responseTools } from "../workers/shared/http.ts";

const CHUNK = 262144,
  MAX = 10000000;
const digest = (b) => createHash("sha256").update(b).digest("hex");
function seal(key, aad, data) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(aad));
  return Buffer.concat([iv, c.update(data), c.final(), c.getAuthTag()]);
}
function open(key, aad, raw) {
  const b = Buffer.from(raw),
    c = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
  c.setAAD(Buffer.from(aad));
  c.setAuthTag(b.subarray(-16));
  return Buffer.concat([c.update(b.subarray(12, -16)), c.final()]);
}
function supported(ext, b) {
  switch (ext) {
    case "txt":
      try {
        return !new TextDecoder("utf8", { fatal: true })
          .decode(b)
          .includes("\0");
      } catch {
        return false;
      }
    case "pdf":
      return (
        b.subarray(0, 5).toString() === "%PDF-" &&
        b.subarray(-1024).includes("%%EOF")
      );
    case "jpg":
    case "jpeg":
      return (
        b.subarray(0, 3).toString("hex") === "ffd8ff" &&
        b.subarray(-2).toString("hex") === "ffd9"
      );
    case "png":
      return (
        b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
        b.subarray(-12).includes("IEND")
      );
    case "docx":
    case "xlsx":
      return (
        b.subarray(0, 4).toString("hex") === "504b0304" &&
        b.includes("[Content_Types].xml") &&
        b.includes(ext === "docx" ? "word/document.xml" : "xl/workbook.xml") &&
        b.includes(Buffer.from("504b0506", "hex")) &&
        !b.includes("vbaProject.bin")
      );
    default:
      return false;
  }
}
function metadata(body, old, filename) {
  if (!body || !["PRIVATE", "RESTRICTED"].includes(body.classification)) return;
  const fields = {};
  for (const [k, max] of Object.entries({
    title: 150,
    description: 1000,
    tags: 250,
    category: 80,
  })) {
    const s = body[k];
    if (typeof s !== "string" || s.length > max || !s.isWellFormed()) return;
    fields[k] = s.trim();
  }
  if (!fields.title) return;
  const locked = !!(
    old?.locked ||
    body.identity ||
    /(aadh?a{1,2}r|aadhaar|passport|(?:^|[^a-z])pan(?:card|[^a-z]|$)|identity|driver.?s? licen[cs]e)/i.test(
      [filename, ...Object.values(fields)].join(" "),
    )
  );
  return {
    ...fields,
    locked,
    classification: locked ? "PRIVATE" : body.classification,
  };
}
async function binary(req, n) {
  if (
    !req.body ||
    req.headers.get("content-type") !== "application/octet-stream"
  )
    return;
  const reader = req.body.getReader(),
    data = Buffer.alloc(n);
  let pos = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return pos === n ? data : null;
    if (pos + value.length > n) {
      void reader.cancel();
      return;
    }
    data.set(value, pos);
    pos += value.length;
  }
}

export function localVault(db, catalog, replaceFacts) {
  const {
    VAULT_WRAPPING_KEY,
    VAULT_KEY_VERSION,
    OWNER_FIREBASE_UID: uid,
  } = process.env;
  const master = Buffer.from(VAULT_WRAPPING_KEY || "", "base64");
  if (master.length !== 32 || VAULT_KEY_VERSION !== "1")
    throw Error("Check VAULT_WRAPPING_KEY and VAULT_KEY_VERSION");
  const key = hkdfSync("sha256", master, uid, "myself/local/vault-a/v1", 32);
  mkdirSync(".local-vault", { recursive: true });
  db.prepare("ATTACH DATABASE ? AS vault").run(
    resolve(".local-vault/originals.sqlite"),
  );
  db.exec(
    "PRAGMA vault.locking_mode=EXCLUSIVE; PRAGMA vault.secure_delete=ON; CREATE TABLE IF NOT EXISTS vault.docs(id TEXT PRIMARY KEY,meta BLOB NOT NULL,wrapped BLOB NOT NULL); CREATE TABLE IF NOT EXISTS vault.parts(id TEXT,idx INTEGER,data BLOB NOT NULL,PRIMARY KEY(id,idx))",
  );
  const docs = new Map(),
    pending = new Map();
  const processing = processingJobs({
    db,
    docs,
    key,
    seal,
    open,
    binary,
    digest,
  });
  const stamp = (d) => d.id + ":" + d.version;
  function register(d) {
    const resource = {
      id: d.id,
      name: d.name,
      kind: "DOCUMENT",
      version: d.version,
      revision: d.revision,
      locked: d.classification === "PRIVATE",
      size: d.size,
      sha256: d.sha256,
      bytes: new Uint8Array(),
      chunk(index) {
        if (
          docs.get(d.id) !== d ||
          !Number.isSafeInteger(index) ||
          index < 0 ||
          index * CHUNK >= d.size
        )
          throw Error();
        const { wrapped } = db
          .prepare("SELECT wrapped FROM vault.docs WHERE id=?")
          .get(d.id);
        const dek = open(key, "key:" + stamp(d), wrapped);
        const { data } = db
          .prepare("SELECT data FROM vault.parts WHERE id=? AND idx=?")
          .get(d.id, index);
        return open(dek, stamp(d) + ":" + index, data);
      },
    };
    docs.set(d.id, d);
    catalog.items = catalog.items.filter((i) => i.id !== d.id);
    catalog.items.push(resource);
  }
  function policy(d) {
    db.prepare(
      "INSERT INTO resource_policies(generation_id,resource_id,resource_kind,current_version_id,policy_revision,classification,lifecycle,identity_locked,original_bytes,created_at,updated_at) VALUES(?,?,'DOCUMENT',?,?,?,'ACTIVE',?,?,?,?)" +
        " ON CONFLICT(generation_id,resource_id) DO UPDATE SET current_version_id=excluded.current_version_id,policy_revision=excluded.policy_revision,classification=excluded.classification,identity_locked=excluded.identity_locked,original_bytes=excluded.original_bytes,updated_at=excluded.updated_at",
    ).run(
      catalog.generation,
      d.id,
      d.version,
      d.revision,
      d.classification,
      +d.locked,
      d.size,
      d.created,
      d.updated,
    );
  }
  for (const row of db.prepare("SELECT id,meta FROM vault.docs").all()) {
    const d = JSON.parse(open(key, "meta:" + row.id, row.meta).toString());
    policy(d);
    register(d);
  }
  const knowledge = knowledgeStore({
    beforeEdit: (previous) => index.beforeEdit(previous),
    db,
    docs,
    catalog,
    key,
    seal,
    open,
    processing,
    replaceFacts,
  });
  const index = retrievalIndex({ db, knowledge, key, seal, open, docs });
  function commit(d, upload, remove = false) {
    db.exec("BEGIN IMMEDIATE");
    try {
      // Drop only affected scopes. Other originals on a mixed link remain accessible.
      if (docs.has(d.id)) {
        knowledge.invalidate(d.id, remove, d.locked);
        if (remove || upload) processing.withdraw(d.id);
        db.prepare(
          "DELETE FROM grant_scopes WHERE generation_id=? AND resource_id=?",
        ).run(catalog.generation, d.id);
        db.prepare(
          "UPDATE restricted_grants SET status='REVOKED',revoked_at=? WHERE generation_id=? AND status='ACTIVE' AND NOT EXISTS(SELECT 1 FROM grant_scopes s WHERE s.grant_id=restricted_grants.grant_id)",
        ).run(Date.now(), catalog.generation);
      }
      if (remove || upload)
        db.prepare("DELETE FROM vault.parts WHERE id=?").run(d.id);
      if (remove) {
        db.prepare("DELETE FROM vault.docs WHERE id=?").run(d.id);
        db.prepare(
          "UPDATE resource_policies SET lifecycle='DELETED',policy_revision=policy_revision+1 WHERE resource_id=? OR parent_document_id=?",
        ).run(d.id, d.id);
      } else {
        const meta = seal(key, "meta:" + d.id, JSON.stringify(d));
        if (upload) {
          db.prepare("INSERT OR REPLACE INTO vault.docs VALUES(?,?,?)").run(
            d.id,
            meta,
            seal(key, "key:" + stamp(d), upload.dek),
          );
          const put = db.prepare("INSERT INTO vault.parts VALUES(?,?,?)");
          upload.parts.forEach((part, i) => put.run(d.id, i, part));
        } else
          db.prepare("UPDATE vault.docs SET meta=? WHERE id=?").run(meta, d.id);
        policy(d);
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    if (remove) {
      docs.delete(d.id);
      catalog.items = catalog.items.filter((r) => r.id !== d.id);
    } else register(d);
    knowledge.refresh();
    for (const [id, u] of pending) if (u.doc.id === d.id) pending.delete(id);
  }
  function holds() {
    let held = 0,
      heldCount = 0,
      staging = 0;
    for (const [id, u] of pending) {
      if (u.until <= Date.now()) {
        pending.delete(id);
        continue;
      }
      held += Math.max(0, u.doc.size - (u.old?.size || 0));
      heldCount += u.old ? 0 : 1;
      staging += u.doc.size;
    }
    return { held, heldCount, staging, derived: index.usage().total };
  }
  setInterval(holds, 60000).unref();
  async function handle(req, path, hash) {
    const { headers, fail } = responseTools(),
      json = (v, status = 200) => Response.json(v, { status, headers });
    const method = req.method,
      [kind, id, action, idx, extra] = path.split("/");
    const owner = Buffer.from(hash);
    const live = () =>
      db
        .prepare("SELECT 1 FROM owner_sessions WHERE " + valid)
        .get(owner, Date.now(), Date.now(), uid);
    const missing = () => fail(404, "RESOURCE_UNAVAILABLE"),
      conflict = () => fail(409, "STALE_REVISION");
    if (kind === "processing") return processing.handle(req, path, live);
    if (kind === "index") return index.handle(req, path, live);
    if (kind === "knowledge" || kind === "approvals")
      return knowledge.handle(req, path, live, index.usage).catch((e) => {
        if (e.code === "DERIVED_LIMIT") return fail(413, e.code);
        throw e;
      });
    if (extra !== undefined) return missing();
    const body =
      method === "POST" || method === "PATCH" ? await readJson(req) : null;
    if (!live()) return fail(401, "AUTH_REQUIRED");
    const usage = holds();
    const old = kind === "documents" && id ? docs.get(id) : undefined;
    if (kind === "documents") {
      if (!id && method === "GET" && path === "documents")
        return json([...docs.values()]);
      if (!old || idx !== undefined) return missing();
      if (method === "GET" && !action) return json(old);
      if (req.headers.get("if-match") !== '"' + old.revision + '"')
        return conflict();
      if (method === "DELETE" && !action) {
        commit(old, null, true);
        return json({ deleted: true }, 202);
      }
      if (
        (action === "metadata" && method === "PATCH") ||
        (action === "classification" && method === "POST")
      ) {
        const meta = metadata({ ...old, ...body }, old, old.name);
        if (!body || !meta) return fail(400, "INVALID_METADATA");
        const d = {
          ...old,
          ...meta,
          revision: old.revision + 1,
          updated: Date.now(),
        };
        commit(d);
        return json(d, 202);
      }
      if (action !== "replacement-uploads") return missing();
    }
    if (method === "POST" && (path === "uploads" || old)) {
      const { name, size } = body || {};
      if (
        typeof name !== "string" ||
        !name.isWellFormed() ||
        name.length > 200 ||
        !name.includes(".") ||
        /[\\/:*?"<>|\x00-\x1f]/.test(name) ||
        name.trim() !== name
      )
        return fail(400, "INVALID_FILENAME");
      const type = name.split(".").pop().toLowerCase();
      if (!["txt", "pdf", "docx", "xlsx", "jpeg", "jpg", "png"].includes(type))
        return fail(415, "UNSUPPORTED_FORMAT");
      if (!Number.isSafeInteger(size) || size < 1 || size > MAX)
        return fail(413, "FILE_SIZE");
      const meta = metadata(body, old, name);
      if (!meta) return fail(400, "INVALID_METADATA");
      if (!old && docs.size + usage.heldCount >= 100)
        return fail(409, "DOCUMENT_LIMIT");
      const used = [...docs.values()].reduce((s, d) => s + d.size, 0);
      if (used + usage.held + size - (old?.size || 0) > 250000000)
        return fail(409, "STORAGE_LIMIT");
      if (usage.staging + size > 25000000 || pending.size >= 4)
        return fail(409, "UPLOAD_BUSY");
      const now = Date.now(),
        uploadId = randomUUID();
      const doc = {
        ...meta,
        name,
        size,
        type,
        id: old?.id || randomUUID(),
        version: randomUUID(),
        revision: (old?.revision || 0) + 1,
        number: (old?.number || 0) + 1,
        created: old?.created || now,
        updated: now,
      };
      if (old) doc.classification = "PRIVATE";
      pending.set(uploadId, {
        doc,
        old,
        owner,
        until: now + 1800000,
        dek: randomBytes(32),
        parts: [],
        hashes: [],
      });
      return json({ uploadId, chunkSize: CHUNK }, 201);
    }
    const u = pending.get(id);
    if (!u || !owner.equals(u.owner)) return missing();
    const { doc, parts, hashes, dek } = u;
    if (!action && method === "DELETE") {
      pending.delete(id);
      return json({ cancelled: true }, 202);
    }
    if (!action && method === "GET")
      return json({ received: parts.length, chunkSize: CHUNK });
    if (method === "PUT" && action === "chunks" && /^\d+$/.test(idx)) {
      const i = Number(idx),
        n = Math.min(CHUNK, doc.size - i * CHUNK);
      if (i > parts.length || n <= 0) return conflict();
      const data = await binary(req, n);
      if (!live() || pending.get(id) !== u || Date.now() >= u.until)
        return missing();
      if (!data || digest(data) !== req.headers.get("x-chunk-sha256"))
        return fail(400, "INTEGRITY");
      const hash = digest(data);
      if (i === parts.length) {
        parts.push(seal(dek, stamp(doc) + ":" + i, data));
        hashes.push(hash);
      } else if (hashes[i] !== hash) return conflict();
      return json({ index: i });
    }
    if (action === "finalize" && method === "POST" && !idx) {
      if (
        u.old !== docs.get(doc.id) ||
        parts.length !== Math.ceil(doc.size / CHUNK) ||
        body?.chunkCount !== parts.length
      )
        return conflict();
      const data = Buffer.concat(
        parts.map((p, i) => open(dek, stamp(doc) + ":" + i, p)),
      );
      doc.sha256 = digest(data);
      if (data.length !== doc.size || doc.sha256 !== body.sha256)
        return fail(400, "INTEGRITY");
      if (!supported(doc.type, data)) return fail(415, "UNSUPPORTED_FORMAT");
      if (!live()) return fail(401, "AUTH_REQUIRED");
      commit(doc, u);
      return json(doc, 202);
    }
    return missing();
  }
  return { handle, holds };
}
