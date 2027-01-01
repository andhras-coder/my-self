import type { Gate } from "../../packages/contracts/src/resources/index.ts";

export async function readiness(db: D1Database) {
  const now = Date.now();
  await db
    .prepare(
      `INSERT OR IGNORE INTO daily_budgets
 (utc_day,budget_scope,max_neurons,max_dynamic_requests,max_ai_calls,state,updated_at)
 VALUES(date('now'),'PUBLIC',4000,500,80,'OPEN',?),
 (date('now'),'OWNER_PUBLIC',2000,0,40,'OPEN',?),
 (date('now'),'PUBLICATION',1000,0,20,'OPEN',?)`,
    )
    .bind(now, now, now)
    .run();
  // A loss of capacity latches the gate until the owner requests a safe resume.
  await db
    .prepare(
      `UPDATE public_gate SET mode='PAUSED',gate_revision=gate_revision+1,updated_at=?
 WHERE mode='OPEN' AND EXISTS(SELECT 1 FROM public_readiness WHERE reason!='READY')`,
    )
    .bind(now)
    .run();
  return db
    .prepare(
      "SELECT limited_windows,manual_pause,mode,gate_revision,updated_at,reason,utc_day,admitted_dynamic_requests,admitted_ai_calls,held_neurons,settled_neurons,observed_at,valid_until,remaining_neurons FROM public_readiness",
    )
    .first<Gate>();
}

// Only a server-selected public model with a verified upper cost may dispatch.
// No provider binding, credentials or paid alternative is supplied by M-12.
export async function runBudgetedAI<T>(
  db: D1Database,
  scope: "PUBLIC" | "OWNER_PUBLIC" | "PUBLICATION",
  maxCost: number,
  dispatch: (signal: AbortSignal) => Promise<{ value: T; neurons: number }>,
) {
  if (!Number.isSafeInteger(maxCost) || maxCost <= 0 || maxCost > 50)
    throw Error("FEATURE_BLOCKED");
  await readiness(db);
  const id = crypto.randomUUID(),
    now = Date.now();
  await db
    .prepare(
      `INSERT INTO ai_reservations VALUES(?,date('now'),?,?,NULL,'RESERVED',?,?)`,
    )
    .bind(id, scope, maxCost, now, now)
    .run();
  const update = async (state: string, cost: number | null = null) =>
    db
      .prepare(
        "UPDATE ai_reservations SET state=?,actual_neurons=?,updated_at=? WHERE ai_reservation_id=?",
      )
      .bind(state, cost, Date.now(), id)
      .run();
  const admitted = await db
    .prepare(
      `UPDATE ai_reservations SET state='DISPATCHED',updated_at=? WHERE ai_reservation_id=? AND state='RESERVED' AND utc_day=date('now')
 AND EXISTS(SELECT 1 FROM remaining_capacity WHERE verified_free=1 AND model_ready=1 AND valid_until>? AND usable>=CASE WHEN budget_scope='PUBLIC' THEN 6000 ELSE 3000 END)
 AND (budget_scope!='PUBLIC' OR EXISTS(SELECT 1 FROM public_gate WHERE mode='OPEN' AND manual_pause=0)) RETURNING ai_reservation_id`,
    )
    .bind(Date.now(), id, Date.now())
    .first();
  if (!admitted) {
    await update("CANCELLED");
    throw Error("FEATURE_BLOCKED");
  }
  try {
    const signal = AbortSignal.timeout(15000);
    const result = await Promise.race([
      dispatch(signal),
      new Promise<never>((_, reject) =>
        signal.addEventListener("abort", () => reject(Error("INTERRUPTED")), {
          once: true,
        }),
      ),
    ]);
    if (
      !Number.isSafeInteger(result.neurons) ||
      result.neurons < 0 ||
      result.neurons > maxCost
    )
      throw Error("COST_UNCERTAIN");
    await update("SETTLED", result.neurons);
    return result.value;
  } catch {
    await db.batch([
      db
        .prepare(
          "UPDATE ai_reservations SET state='UNCERTAIN',updated_at=? WHERE ai_reservation_id=? AND state='DISPATCHED'",
        )
        .bind(Date.now(), id),
      db.prepare("DELETE FROM free_capacity"),
    ]);
    throw Error("AI_OUTCOME_UNCERTAIN");
  }
}
