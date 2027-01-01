import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

// Local development and tests only. Each process starts with an empty database.
export function localControl(uid) {
  if (!uid) throw new Error("Missing OWNER_FIREBASE_UID");
  const db = new DatabaseSync(":memory:");
  db.exec(
    readFileSync(
      new URL(
        "../database/migrations/control/0001_owner_login.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  db.exec(
    readFileSync(
      new URL(
        "../database/migrations/control/0002_access.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const now = Date.now();
  db.prepare("INSERT INTO owner_accounts VALUES ('owner', ?, 1, 1, ?, ?)").run(
    uid,
    now,
    now,
  );
  const binding = {
    async batch(statements) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map((s) => s.run());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    prepare(sql) {
      const statement = db.prepare(sql);
      return {
        bind(...values) {
          const args = values.map((v) =>
            v instanceof ArrayBuffer ? new Uint8Array(v) : v,
          );
          return {
            run: () => statement.run(...args),
            all: () => ({ results: statement.all(...args) }),
            first: () => statement.get(...args) ?? null,
          };
        },
      };
    },
  };
  return { db, binding };
}
