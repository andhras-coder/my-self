import { randomUUID, hkdfSync } from "node:crypto";
import { readJson } from "../workers/shared/access.ts";
import { documentPlan } from "../apps/owner/src/knowledge/preprocess.ts";
import { responseTools } from "../workers/shared/http.ts";

// The classifier is a conservative backstop. Exact owner review is still required.
function sensitive(item) {
  const s = [item.title, item.text]
    .join(" ")
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "");
  return /(?:\p{Nd}[\s().+/-]*){7}|[a-z]{5}\s*\d{4}\s*[a-z]\b|\b[a-z]\d{7}\b|[^\s@]+@[^\s@]+|\b(?:a+dha+r|pan card|passport|ifsc|bank account|cvv|salary|password|secret|api[ _-]?key|private key|residential address|date of birth|medical record|ssn|credit card|debit card)\b|ఆధార్|వేతనం|data:|https?:\/\/|[a-z0-9+/]{64}/iu.test(
    s,
  );
}
const clean = (v, n) =>
  typeof v === "string" &&
  v.isWellFormed() &&
  v.length <= n &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v);
export function knowledgeStore({
  beforeEdit,
  db,
  docs,
  catalog,
  key,
  seal,
  open,
  processing,
  replaceFacts,
}) {
  const secret = hkdfSync("sha256", key, "", "owner/knowledge/v1", 32);
  const sql = (q) => db.prepare(q);
  db.exec(
    "CREATE TABLE IF NOT EXISTS vault.knowledge(id TEXT,revision INTEGER,payload BLOB NOT NULL,PRIMARY KEY(id,revision))",
  );
  const pending = new Map();
  function decode(row) {
    if (!row) return;
    return JSON.parse(
      open(secret, row.id + ":" + row.revision, row.payload).toString(),
    );
  }
  const latest = () =>
    sql(
      "SELECT * FROM vault.knowledge k WHERE revision=(SELECT max(revision) FROM vault.knowledge WHERE id=k.id)",
    )
      .all()
      .map(decode);
  const get = (id) =>
    decode(
      sql(
        "SELECT * FROM vault.knowledge WHERE id=? ORDER BY revision DESC LIMIT 1",
      ).get(id),
    );
  function valid(k) {
    const doc = docs.get(k.source);
    return (
      !k.stale &&
      (!k.source ||
        (doc &&
          doc.version === k.sourceVersion &&
          doc.revision === k.sourceRevision))
    );
  }
  function blocked(k) {
    return !valid(k) || k.locked || docs.get(k.source)?.locked || sensitive(k);
  }
  function drop(id) {
    sql("DELETE FROM grant_scopes WHERE generation_id=? AND resource_id=?").run(
      catalog.generation,
      id,
    );
    sql(
      "UPDATE restricted_grants SET status='REVOKED',revoked_at=? WHERE generation_id=? AND status='ACTIVE' AND NOT EXISTS(SELECT 1 FROM grant_scopes s WHERE s.grant_id=restricted_grants.grant_id)",
    ).run(Date.now(), catalog.generation);
    sql(
      "UPDATE resource_policies SET lifecycle='DELETED' WHERE generation_id=? AND resource_id=?",
    ).run(catalog.generation, id);
    for (const [token, p] of pending) if (p.id === id) pending.delete(token);
  }
  function save(k, event, classification = "Private") {
    drop(k.id);
    const next = {
      ...k,
      classification,
      event,
      revision: k.revision + 1,
      version: randomUUID(),
      updated: Date.now(),
    };
    sql("INSERT INTO vault.knowledge VALUES(?,?,?)").run(
      k.id,
      next.revision,
      seal(secret, k.id + ":" + next.revision, JSON.stringify(next)),
    );
    return next;
  }
  function refresh() {
    const current = latest();
    catalog.items = catalog.items.filter((r) => r.kind !== "KNOWLEDGE");
    const facts = [];
    for (const k of current) {
      if (k.classification === "Private" || blocked(k)) continue;
      if (k.classification === "Public") {
        facts.push({ id: k.version, title: k.title, text: k.text });
        continue;
      }
      // A curated excerpt has its own grant. Source version checks are enforced
      // by valid() and synchronously invalidated with the original document.
      sql(
        "INSERT INTO resource_policies(generation_id,resource_id,resource_kind,current_version_id,policy_revision,classification,lifecycle,identity_locked,original_bytes,created_at,updated_at) VALUES(?,?,'KNOWLEDGE',?,?,'RESTRICTED','ACTIVE',0,0,?,?) ON CONFLICT(generation_id,resource_id) DO UPDATE SET current_version_id=excluded.current_version_id,policy_revision=excluded.policy_revision,lifecycle='ACTIVE'",
      ).run(
        catalog.generation,
        k.id,
        k.version,
        k.revision,
        k.created,
        k.updated,
      );
      catalog.items.push({
        name: k.title,
        id: k.id,
        version: k.version,
        revision: k.revision,
        kind: "KNOWLEDGE",
        bytes: new TextEncoder().encode(k.text),
      });
    }
    replaceFacts?.(facts);
  }
  refresh();
  function invalidate(source, remove, locked) {
    const linked = latest().filter((k) => k.source === source);
    if (!linked.length) return;
    replaceFacts?.([]);
    for (const k of linked) {
      if (remove) {
        drop(k.id);
        sql("DELETE FROM vault.knowledge WHERE id=?").run(k.id);
      } else if (!k.stale || (locked && !k.locked))
        save(
          { ...k, stale: true, locked: !!(locked || k.locked) },
          "Source changed",
        );
    }
  }
  function mutate(fn, usage) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      if (usage) {
        const { total, limit } = usage();
        if (total > limit)
          throw Object.assign(Error("Derived storage full"), {
            code: "DERIVED_LIMIT",
          });
      }
      refresh();
      db.exec("COMMIT");
      return result;
    } catch (e) {
      db.exec("ROLLBACK");
      refresh();
      throw e;
    }
  }
  async function handle(req, path, live, usage) {
    const { headers, fail } = responseTools(),
      json = (value, status = 200) => Response.json(value, { status, headers });
    const missing = () => fail(404, "NOT_FOUND"),
      conflict = () => fail(409, "CONTENT_CHANGED"),
      unsafe = () => fail(403, "SENSITIVE_CONTENT");
    const [kind, id, action, more] = path.split("/");
    if (more !== undefined) return missing();
    const method = req.method,
      body = method === "POST" ? await readJson(req) : null;
    if (!live()) return fail(401, "AUTH_REQUIRED");
    for (const [token, v] of pending)
      if (v.until < Date.now()) pending.delete(token);
    if (kind === "approvals") {
      const candidate = pending.get(id);
      if (action === "withdraw" && method === "POST") {
        const item = latest().find(
          (k) => k.version === id && k.classification === "Public",
        );
        if (!item) return conflict();
        if (body?.classification === "Restricted" && blocked(item))
          return unsafe();
        return json(
          mutate(() =>
            save(
              item,
              "Withdrawn",
              body?.classification === "Restricted" ? "Restricted" : "Private",
            ),
          ),
          202,
        );
      }
      if (!candidate) return conflict();
      if (method === "GET" && !action) {
        const item = get(candidate.id);
        if (!item || item.version !== candidate.version) return conflict();
        return json({
          id: item.id,
          version: item.version,
          title: item.title,
          text: item.text,
        });
      }
      if (
        method !== "POST" ||
        action !== "publish" ||
        body?.confirmed !== true ||
        body.version !== candidate.version
      )
        return conflict();
      const tokens = [
        id,
        ...(Array.isArray(body.additional) ? body.additional : []),
      ];
      if (tokens.length > 25 || new Set(tokens).size !== tokens.length)
        return conflict();
      const selected = tokens.map((token) => pending.get(token));
      if (
        selected.some((v) => !v || v.session !== candidate.session) ||
        candidate.session !== req.headers.get("X-CSRF-Token") ||
        new Set(selected.map((v) => v.id)).size !== tokens.length
      )
        return conflict();
      const items = selected.map((v) => get(v.id));
      if (
        items.some(
          (k, i) =>
            !k ||
            k.version !== selected[i].version ||
            k.classification === "Public",
        )
      )
        return conflict();
      if (items.some(blocked)) return unsafe();
      if (!replaceFacts) return fail(503, "PUBLIC_UNAVAILABLE");
      return json(
        mutate(() => items.map((k) => save(k, "Published", "Public")), usage),
        202,
      );
    }
    if (!id && method === "GET")
      return json({ items: latest().sort((a, b) => b.updated - a.updated) });
    if (id === "consolidate" && !action && method === "POST") {
      const doc = typeof body?.source === "string" && docs.get(body.source);
      const output =
        typeof body?.job === "string" && processing.sections(body.job);
      if (
        !doc ||
        !output ||
        output.job.document !== doc.id ||
        doc.version !== body.sourceVersion ||
        doc.revision !== body.sourceRevision
      )
        return conflict();
      const current = latest();
      const previous = current.filter(
        (k) => k.job === body.job && k.consolidated,
      );
      let plan;
      try {
        plan = documentPlan(output.sections);
      } catch {
        return fail(400, "INVALID_INPUT");
      }
      const pendingParts = plan.filter(
        (p) =>
          !previous.some(
            (k) => k.reference === p.reference && k.page === p.page,
          ),
      );
      if (!plan.length || plan.some((p) => !clean(p.text, 3000)))
        return fail(400, "INVALID_INPUT");
      if (current.length + pendingParts.length > 500)
        return fail(409, "ITEM_LIMIT");
      mutate(() => {
        for (const p of pendingParts) {
          save(
            {
              ...p,
              id: randomUUID(),
              revision: 0,
              created: Date.now(),
              title: p.reference.slice(0, 100),
              category: doc.category?.slice(0, 60) || "Document",
              tags: "",
              consolidated: true,
              source: doc.id,
              sourceVersion: doc.version,
              sourceRevision: doc.revision,
              job: body.job,
              locked: doc.locked,
            },
            "Created",
          );
        }
        processing.finishReview(body.job);
      }, usage);
      return json({ created: pendingParts.length }, 202);
    }
    if (id === "finish-review" && !action && method === "POST")
      return typeof body?.job === "string" && processing.finishReview(body.job)
        ? json({ finished: true })
        : conflict();
    const k = id ? get(id) : null;
    if (id && !k) return missing();
    if (k && method === "GET") {
      if (!action) return json(k);
      if (action === "approvals")
        return json(
          sql("SELECT * FROM vault.knowledge WHERE id=? ORDER BY revision DESC")
            .all(id)
            .map(decode),
        );
      return missing();
    }
    if (k && req.headers.get("if-match") !== '"' + k.version + '"')
      return conflict();
    if (k && method === "DELETE" && !action) {
      mutate(() => {
        drop(k.id);
        sql("DELETE FROM vault.knowledge WHERE id=?").run(k.id);
      });
      return json({ deleted: true }, 202);
    }
    if (method !== "POST" || !body) return fail(400, "INVALID_INPUT");
    if (k && action === "approvals") {
      if (blocked(k)) return unsafe();
      if (k.classification === "Public" || pending.size >= 250)
        return conflict();
      const approval = randomUUID();
      pending.set(approval, {
        id,
        version: k.version,
        session: req.headers.get("X-CSRF-Token"),
        until: Date.now() + 600000,
      });
      return json(
        { approval, version: k.version, title: k.title, text: k.text },
        201,
      );
    }
    if (k && action === "classification") {
      if (!["Private", "Restricted"].includes(body.classification))
        return fail(400, "INVALID_INPUT");
      if (body.classification === "Restricted" && blocked(k)) return unsafe();
      return json(
        mutate(() =>
          save(
            k,
            k.classification === "Public" ? "Withdrawn" : "Reclassified",
            body.classification,
          ),
        ),
        202,
      );
    }
    if (id && action !== "versions") return missing();
    if (
      !clean(body.title, 120) ||
      !body.title.trim() ||
      !clean(body.text, 3000) ||
      !body.text.trim() ||
      !clean(body.category, 60) ||
      !clean(body.tags, 200)
    )
      return fail(400, "INVALID_INPUT");
    let base = k || {
      id: randomUUID(),
      revision: 0,
      created: Date.now(),
      locked: false,
    };
    if (k && !valid(k)) return conflict();
    if (!k && body.source) {
      const doc = docs.get(body.source);
      if (
        !doc ||
        doc.version !== body.sourceVersion ||
        doc.revision !== body.sourceRevision
      )
        return conflict();
      const output = processing.sections(body.job);
      if (
        !output ||
        output.job.document !== doc.id ||
        !Number.isInteger(body.page) ||
        !output.sections[body.page]
      )
        return conflict();
      const section = output.sections[body.page];
      if (
        !clean(body.excerpt, 3000) ||
        !body.excerpt.trim() ||
        !section.text.includes(body.excerpt)
      )
        return conflict();
      base = {
        ...base,
        source: doc.id,
        sourceVersion: doc.version,
        sourceRevision: doc.revision,
        job: body.job,
        page: body.page,
        reference: section.source,
        excerpt: body.excerpt,
        locked: doc.locked,
      };
    }
    const next = {
      ...base,
      title: body.title.trim(),
      text: body.text.trim(),
      category: body.category.trim(),
      tags: body.tags.trim(),
    };
    const restricted = body.classification === "Restricted";
    if (restricted && blocked(next)) return unsafe();
    if (!k && latest().length >= 500) return fail(409, "ITEM_LIMIT");
    return json(
      mutate(() => {
        const restore = k && beforeEdit?.(k);
        const updated = save(
          next,
          k ? "Edited" : "Created",
          restricted ? "Restricted" : "Private",
        );
        restore?.(updated);
        return updated;
      }, usage),
      202,
    );
  }
  return { handle, invalidate, refresh, latest, get, valid };
}
