import { responseTools, type Env } from "./auth/shared.ts";
import { readJson } from "../../shared/access.ts";
import { readiness } from "../../shared/budgets.ts";
import {
  limits,
  type StorageUsage,
  type Usage,
  type Workload,
} from "../../../packages/contracts/src/resources/index.ts";

async function storage(env: Env) {
  const generation = env.RESOURCES?.generation;
  if (!generation) return null;
  const ledger = await env.CONTROL_DB.prepare(
    `SELECT originals_count AS count,original_bytes AS bytes,
 reserved_original_count AS heldCount,reserved_original_delta AS held,
 derived_bytes AS derived,generated_bytes AS generated,staging_reserved_bytes AS staging,
 CASE WHEN physical_observed_at IS NOT NULL THEN physical_observed_bytes END AS physical,physical_observed_at AS observed
 FROM capacity_ledgers WHERE generation_id=? AND state IN ('OPEN','FROZEN')`,
  )
    .bind(generation)
    .first<StorageUsage>();
  if (ledger || !env.LOCAL_SAMPLES) return ledger;
  // Only the local adapter has no outstanding uploads and no physical vault.
  const local = await env.CONTROL_DB.prepare(
    `SELECT count(*) AS count,coalesce(sum(original_bytes),0) AS bytes
 FROM resource_policies WHERE generation_id=? AND lifecycle='ACTIVE' AND resource_kind='DOCUMENT'`,
  )
    .bind(generation)
    .first<{ count: number; bytes: number }>();
  return local
    ? {
        ...local,
        held: 0,
        heldCount: 0,
        derived: null,
        generated: null,
        staging: null,
        ...env.VAULT?.holds(),
        physical: null,
        observed: null,
      }
    : null;
}

export async function reserveOriginal(
  db: D1Database,
  generation: string,
  bytes: number,
  physicalHold: number,
) {
  if (
    !Number.isSafeInteger(bytes) ||
    bytes < 1 ||
    bytes > limits.original ||
    !Number.isSafeInteger(physicalHold) ||
    physicalHold < bytes
  )
    return null;
  const now = Date.now();
  return db
    .prepare(
      `UPDATE capacity_ledgers SET reserved_original_count=reserved_original_count+1,
 reserved_original_delta=reserved_original_delta+?,staging_reserved_bytes=staging_reserved_bytes+?,updated_at=?
 WHERE generation_id=? AND state='OPEN' AND physical_observed_at BETWEEN ? AND ?
 AND originals_count+reserved_original_count<100 AND original_bytes+reserved_original_delta+?<=250000000
 AND staging_reserved_bytes+?<=25000000 AND physical_observed_bytes+staging_reserved_bytes+reserved_derived_bytes+reserved_generated_bytes+?<=400000000
 RETURNING generation_id`,
    )
    .bind(
      bytes,
      physicalHold,
      now,
      generation,
      now - 300000,
      now,
      bytes,
      physicalHold,
      physicalHold,
    )
    .first();
}

async function sweep(db: D1Database, now: number) {
  await db.batch([
    db
      .prepare(
        "UPDATE workload_runs SET state='Interrupted',ended=deadline,clean=1 WHERE state='Running' AND deadline<=?",
      )
      .bind(now),
    db
      .prepare(
        "DELETE FROM workload_runs WHERE id IN (SELECT id FROM workload_runs WHERE started<? LIMIT 50)",
      )
      .bind(now - 30 * 86400000),
  ]);
}

// No payload is staged. The guarded operation only prepares a response; it cannot send it until admitted.
export async function prepareDownload(
  db: D1Database,
  bytes: number,
  prepare: () => Response,
) {
  const now = Date.now(),
    id = crypto.randomUUID(),
    deadline = now + 10000;
  const { fail } = responseTools();
  await sweep(db, now);
  const slot = await db
    .prepare(
      `INSERT INTO workload_runs(id,kind,state,started,deadline,bytes)
 SELECT ?,'Original download','Running',?,?,? WHERE ? BETWEEN 1 AND 262144 AND
 (SELECT count(*) FROM workload_runs WHERE state='Running')<2 RETURNING id`,
    )
    .bind(id, now, deadline, bytes, bytes)
    .first();
  if (!slot) {
    await db
      .prepare(
        "INSERT INTO workload_runs VALUES(?,'Original download','Blocked',?,?,?,?,1)",
      )
      .bind(id, now, deadline, now, bytes)
      .run();
    return fail(503, "FEATURE_BLOCKED");
  }
  try {
    const response = prepare();
    const end = Date.now();
    const done = await db
      .prepare(
        `UPDATE workload_runs SET ended=?,state='Completed',clean=1 WHERE id=? AND state='Running' AND deadline>? RETURNING id`,
      )
      .bind(end, id, end)
      .first();
    if (!done) return fail(503, "FEATURE_BLOCKED");
    return response;
  } catch {
    await db
      .prepare(
        "UPDATE workload_runs SET state='Failed',clean=1,ended=? WHERE id=? AND state='Running'",
      )
      .bind(Date.now(), id)
      .run();
    return fail(503, "FEATURE_BLOCKED");
  }
}

async function jobs(db: D1Database) {
  await sweep(db, Date.now());
  return (
    await db
      .prepare("SELECT * FROM workload_runs ORDER BY started DESC LIMIT 100")
      .all<Workload>()
  ).results;
}
export async function resources(
  req: Request,
  path: string,
  env: Env,
  recheck: () => Promise<boolean>,
) {
  const db = env.PUBLIC_DB;
  const { headers, fail } = responseTools();
  const json = (value: unknown, status = 200) =>
    Response.json(value, { headers, status });
  if (req.method === "GET" && path === "resources/usage") {
    const [usage, gate, runs, history] = await Promise.all([
      storage(env).catch(() => null),
      db ? readiness(db).catch(() => null) : null,
      jobs(env.CONTROL_DB).catch(() => null),
      db
        ? db
            .prepare(
              "SELECT utc_day AS day,settled_neurons+held_neurons AS neurons FROM daily_budgets WHERE budget_scope='PUBLIC' AND utc_day>=date('now','-6 days') ORDER BY utc_day",
            )
            .all<{ day: string; neurons: number }>()
            .then((r) => r.results)
            .catch(() => [])
        : [],
    ]);
    return json({
      storage: usage,
      at: Date.now(),
      gate,
      history,
      jobs: runs,
      sample: !!env.LOCAL_SAMPLES,
      preparedBytes: await env.CONTROL_DB.prepare(
        "SELECT coalesce(sum(amount),0) AS bytes FROM owner_usage_daily WHERE utc_day=date('now') AND metric='DOWNLOAD_BYTES'",
      )
        .first<{ bytes: number }>()
        .then((row) => row?.bytes ?? null)
        .catch(() => null),
    } satisfies Usage);
  }
  const job = path.match(/^processing\/jobs(?:\/([a-f0-9-]{36}))?$/);
  if (req.method === "GET" && job) {
    if (!job[1]) return json({ items: await jobs(env.CONTROL_DB) });
    await sweep(env.CONTROL_DB, Date.now());
    const item = await env.CONTROL_DB.prepare(
      "SELECT * FROM workload_runs WHERE id=?",
    )
      .bind(job[1])
      .first();
    return item ? json(item) : fail(404, "NOT_FOUND");
  }
  if (!db) return fail(503, "AUTHORITY_UNAVAILABLE");
  const op = path.match(/^operations\/([a-f0-9-]{36})$/);
  if (op && req.method === "GET") {
    const result = await db
      .prepare(
        "SELECT id AS operationId,pause,changed FROM gate_changes WHERE id=?",
      )
      .bind(op[1])
      .first<{ operationId: string; pause: number; changed: number }>();
    return result
      ? json({ ...result, status: "COMPLETED" })
      : fail(404, "NOT_FOUND");
  }
  if (path !== "resources/public-pause" || req.method !== "POST")
    return fail(404, "NOT_FOUND");
  const body = await readJson(req),
    id = req.headers.get("Idempotency-Key") ?? "";
  if (
    !body ||
    typeof body.pause !== "boolean" ||
    !Number.isSafeInteger(body.revision) ||
    !/^[a-f0-9-]{36}$/.test(id)
  )
    return fail(400, "INVALID_REQUEST");
  const pause = Number(body.pause);
  const accepted = () => json({ operationId: id, status: "COMPLETED" }, 202);
  const previous = await db
    .prepare("SELECT pause,revision FROM gate_changes WHERE id=?")
    .bind(id)
    .first<{ pause: number; revision: number }>();
  if (previous)
    return previous.pause === pause && previous.revision === body.revision
      ? accepted()
      : fail(409, "CONFLICT");
  const gate = await readiness(db);
  if (!gate || (!pause && gate.reason !== "READY"))
    return fail(503, "FEATURE_BLOCKED");
  if (gate.gate_revision !== body.revision) return fail(409, "CONFLICT");
  if (!(await recheck())) return fail(401, "AUTH_REQUIRED");
  try {
    await db
      .prepare("INSERT INTO gate_changes VALUES(?,?,?,?)")
      .bind(id, pause, body.revision, Date.now())
      .run();
    return accepted();
  } catch {
    return fail(409, "CONFLICT");
  }
}
