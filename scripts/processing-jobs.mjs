import { randomUUID, hkdfSync } from "node:crypto";
import { readJson } from "../workers/shared/access.ts";
import { responseTools } from "../workers/shared/http.ts";
import { limits } from "../packages/contracts/src/resources/index.ts";

// Owner-only local job history. Originals never enter these tables.
export function processingJobs({ db, docs, key, seal, open, binary, digest }) {
  const secret = hkdfSync("sha256", key, "", "processing/v1", 32);
  const chunk = 262144;
  db.exec(`CREATE TABLE IF NOT EXISTS vault.processing(
 id TEXT PRIMARY KEY, document TEXT NOT NULL, version TEXT NOT NULL,
 state TEXT NOT NULL, started INTEGER NOT NULL, deadline INTEGER NOT NULL,
 bytes INTEGER NOT NULL DEFAULT 0, detail BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS vault.extraction(
 job TEXT NOT NULL REFERENCES processing(id) ON DELETE CASCADE,
 idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(job,idx));`);
  const sql = (q) => db.prepare(q);
  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  const usage = () =>
    sql("SELECT coalesce(sum(bytes),0) n FROM vault.processing").get().n;
  const active = "state IN ('Pending','Processing')";
  const aad = (j) => [j.document, j.version, j.id].join(":");
  function save(j) {
    const {
      document,
      version,
      id,
      state,
      started,
      deadline,
      bytes,
      ...detail
    } = j;
    sql(
      "INSERT INTO vault.processing VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,bytes=excluded.bytes,detail=excluded.detail",
    ).run(
      id,
      document,
      version,
      state,
      started,
      deadline,
      bytes,
      seal(secret, aad(j) + ":" + state, JSON.stringify(detail)),
    );
  }
  function decode(row) {
    if (!row) return;
    const { detail, ...job } = row;
    return {
      ...job,
      ...JSON.parse(
        open(secret, aad(row) + ":" + row.state, detail).toString(),
      ),
    };
  }
  function finish(j, state, reason) {
    j.state = state;
    j.ended = Date.now();
    if (reason) {
      j.reason = reason;
      j.bytes = 0;
      sql("DELETE FROM vault.extraction WHERE job=?").run(j.id);
    }
    save(j);
    sql(
      "UPDATE workload_runs SET state=?,ended=?,bytes=?,clean=1 WHERE id=?",
    ).run(
      reason
        ? state === "Blocked"
          ? "Blocked"
          : state === "Cancelled"
            ? "Interrupted"
            : "Failed"
        : "Completed",
      j.ended,
      j.bytes,
      j.id,
    );
    return j;
  }
  function expire(now) {
    const rows = sql(
      "SELECT * FROM vault.processing WHERE " + active + " AND deadline<=?",
    ).all(now);
    if (rows.length)
      transaction(() =>
        rows.forEach((row) => finish(decode(row), "Failed", "Interrupted")),
      );
  }
  expire(Number.MAX_SAFE_INTEGER);
  setInterval(() => {
    try {
      expire(Date.now());
    } catch {
      console.warn("Processing cleanup deferred");
    }
  }, 60000).unref();
  function withdraw(id) {
    sql(
      "UPDATE workload_runs SET state='Interrupted',ended=?,clean=1 WHERE id IN (SELECT id FROM vault.processing WHERE document=?) AND state='Running'",
    ).run(Date.now(), id);
    sql(
      "DELETE FROM vault.extraction WHERE job IN (SELECT id FROM vault.processing WHERE document=?)",
    ).run(id);
    sql("DELETE FROM vault.processing WHERE document=?").run(id);
  }
  const get = (id) =>
    decode(sql("SELECT * FROM vault.processing WHERE id=?").get(id));
  const part = (j, i) =>
    open(
      secret,
      aad(j) + ":" + i,
      sql("SELECT data FROM vault.extraction WHERE job=? AND idx=?").get(
        j.id,
        i,
      ).data,
    );
  async function handle(req, path, live) {
    const { headers, fail } = responseTools(),
      json = (data, status = 200) => Response.json(data, { status, headers });
    const missing = () => fail(404, "NOT_FOUND"),
      busy = () => fail(409, "PROCESSING_CONFLICT");
    const match = path.match(
      /^processing\/jobs(?:\/([a-f0-9-]{36})(?:\/(stage|failure|retry|review|finalize|text-chunks\/[0-9]+))?)?$/,
    );
    if (!match) return missing();
    const [, id, action] = match,
      method = req.method;
    const body = method === "POST" ? await readJson(req) : null;
    if (!live()) return fail(401, "AUTH_REQUIRED");
    expire(Date.now());
    if (!id && method === "GET")
      return json({
        items: sql("SELECT * FROM vault.processing ORDER BY started DESC")
          .all()
          .map(decode),
      });
    const j = id ? get(id) : null;
    if (id && !j) return missing();
    const d = docs.get(j?.document ?? body?.document);
    if (!d || d.version !== (j?.version ?? body?.version)) return missing();
    if (method === "POST" && (!id || action === "retry")) {
      if (id && j.state !== "Failed") return busy();
      const mode = j?.mode ?? body.mode;
      if (
        !["Auto", "Text", "OCR"].includes(mode) ||
        (mode === "OCR" && !["pdf", "jpeg", "jpg", "png"].includes(d.type)) ||
        (mode === "Text" && ["png", "jpg", "jpeg"].includes(d.type))
      )
        return fail(400, "INVALID_METHOD");
      if (sql("SELECT 1 FROM vault.processing WHERE " + active).get())
        return busy();
      const started = Date.now(),
        job = {
          document: d.id,
          version: d.version,
          id: randomUUID(),
          mode,
          started,
          deadline: started + 600000,
          state: "Pending",
          bytes: 0,
          received: 0,
        };
      transaction(() => {
        const oldest = sql(
          "SELECT id FROM vault.processing WHERE document=? ORDER BY started DESC LIMIT -1 OFFSET 9",
        ).all(d.id);
        for (const row of oldest) {
          sql("DELETE FROM vault.extraction WHERE job=?").run(row.id);
          sql("DELETE FROM vault.processing WHERE id=?").run(row.id);
        }
        save(job);
        sql("INSERT INTO workload_runs VALUES(?,?,'Running',?,?,NULL,0,0)").run(
          job.id,
          mode === "OCR" ? "OCR" : "Document processing",
          started,
          job.deadline,
        );
      });
      return json(job, 201);
    }
    if (!j) return missing();
    if (method === "GET" && (!action || action === "stage")) return json(j);
    const complete = ["Completed", "Review required"].includes(j.state);
    if (
      method === "POST" &&
      action === "review" &&
      j.state === "Review required"
    ) {
      j.state = "Completed";
      j.reviewed = Date.now();
      save(j);
      return json(j);
    }
    if (action?.startsWith("text-chunks/")) {
      const i = Number(action.split("/")[1]);
      if (!Number.isSafeInteger(i) || i * chunk >= j.bytes) return missing();
      if (method === "GET" && complete) {
        headers.set("Content-Type", "application/octet-stream");
        return new Response(part(j, i), { headers });
      }
      if (method !== "PUT" || j.state !== "Processing" || i > j.received)
        return busy();
      const data = await binary(req, Math.min(chunk, j.bytes - i * chunk));
      if (
        !live() ||
        !data ||
        digest(data) !== req.headers.get("x-chunk-sha256")
      )
        return fail(400, "INVALID_CHUNK");
      const current = get(id);
      if (
        !current ||
        current.state !== "Processing" ||
        current.deadline <= Date.now()
      )
        return busy();
      if (i < current.received)
        return part(current, i).equals(data) ? json(current) : busy();
      transaction(() => {
        sql("INSERT INTO vault.extraction VALUES(?,?,?)").run(
          id,
          i,
          seal(secret, aad(j) + ":" + i, data),
        );
        current.received++;
        save(current);
      });
      return json(current);
    }
    if (!["Pending", "Processing"].includes(j.state)) return busy();
    if (method === "DELETE" && !action)
      return json(
        transaction(() => finish(j, "Cancelled", "Cancelled")),
        202,
      );
    if (method !== "POST" || !body) return missing();
    if (action === "failure") {
      const blocked = [
        "Unsafe",
        "Protected",
        "Malformed",
        "Unsupported",
        "Limit",
      ].includes(body.reason);
      const reason =
        blocked ||
        ["Interrupted", "No text", "OCR failed", "Timeout"].includes(
          body.reason,
        )
          ? body.reason
          : "Extraction failed";
      return json(
        transaction(() => finish(j, blocked ? "Blocked" : "Failed", reason)),
      );
    }
    if (action === "stage" && j.state === "Pending" && body.begin === true) {
      j.state = "Processing";
      save(j);
      return json(j, 201);
    }
    if (action === "stage" && !j.bytes) {
      if (
        !Number.isSafeInteger(body.bytes) ||
        body.bytes < 1 ||
        body.bytes > 10000000 ||
        body.bytes +
          usage() +
          sql(
            "SELECT coalesce(sum(length(payload)),0) n FROM vault.knowledge",
          ).get().n +
          sql(
            "SELECT coalesce(sum(length(payload)),0) n FROM vault.retrieval",
          ).get().n >
          limits.derived
      )
        return fail(413, "DERIVED_LIMIT");
      j.bytes = body.bytes;
      j.state = "Processing";
      save(j);
      return json(j, 201);
    }
    if (
      action === "finalize" &&
      j.state === "Processing" &&
      j.received === Math.ceil(j.bytes / chunk)
    ) {
      const raw = Buffer.concat(
        Array.from({ length: j.received }, (_, i) => part(j, i)),
      );
      if (digest(raw) !== body.sha256) return fail(400, "INTEGRITY");
      let sections;
      try {
        sections = JSON.parse(
          new TextDecoder("utf8", { fatal: true }).decode(raw),
        );
      } catch {
        return fail(400, "INVALID_OUTPUT");
      }
      if (
        !Array.isArray(sections) ||
        !sections.length ||
        sections.length > 100 ||
        !sections.every(
          (p) =>
            p &&
            typeof p.source === "string" &&
            typeof p.text === "string" &&
            (p.method == null ||
              [
                "Native",
                "OCR",
                "Mixed",
                "Text",
                "Word",
                "Spreadsheet",
              ].includes(p.method)) &&
            (p.nativeText == null || typeof p.nativeText === "string") &&
            (p.warnings == null ||
              (Array.isArray(p.warnings) &&
                p.warnings.length <= 12 &&
                p.warnings.every(
                  (w) => typeof w === "string" && w.length <= 250,
                ))) &&
            (!p.regions ||
              (Array.isArray(p.regions) &&
                p.regions.every(
                  (r) =>
                    typeof r?.text === "string" &&
                    Number.isFinite(r.confidence) &&
                    r.confidence >= 0 &&
                    r.confidence <= 100,
                ))) &&
            (!p.rows ||
              (Array.isArray(p.rows) &&
                p.rows.every(
                  (r) =>
                    Array.isArray(r) && r.every((c) => typeof c === "string"),
                ))) &&
            (p.confidence == null ||
              (Number.isFinite(p.confidence) &&
                p.confidence >= 0 &&
                p.confidence <= 100)),
        ) ||
        !sections.some((p) => p.text.trim())
      )
        return fail(400, "INVALID_OUTPUT");
      j.pages = sections.length;
      j.sha256 = body.sha256;
      j.ocr = sections.some((p) => p.ocr);
      const review = sections.some(
        (p) =>
          !p.text.trim() ||
          p.warnings?.length ||
          (p.ocr &&
            (p.confidence == null ||
              p.confidence < 90 ||
              p.regions?.some((r) => r.confidence < 90))),
      );
      return json(
        transaction(() => finish(j, review ? "Review required" : "Completed")),
        202,
      );
    }
    return missing();
  }
  function sections(id) {
    const j = get(id);
    if (
      !j ||
      j.state !== "Completed" ||
      docs.get(j.document)?.version !== j.version
    )
      return;
    const data = Buffer.concat(
      Array.from({ length: j.received }, (_, i) => part(j, i)),
    );
    if (digest(data) !== j.sha256)
      throw Error("Extraction integrity check failed");
    return { job: j, sections: JSON.parse(data.toString("utf8")) };
  }
  function finishReview(id) {
    const j = get(id);
    if (
      !j ||
      j.state !== "Completed" ||
      docs.get(j.document)?.version !== j.version
    )
      return false;
    j.knowledgeReviewed = Date.now();
    save(j);
    return true;
  }
  return { handle, withdraw, usage, sections, finishReview };
}
