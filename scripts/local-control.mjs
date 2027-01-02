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
  db.exec(
    readFileSync(
      new URL(
        "../database/migrations/control/0003_resources.sql",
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
  return { db, binding: adapter(db) };
}
export function localPublic() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    readFileSync(
      new URL(
        "../database/migrations/public/0001_resources.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  // Only the owner adapter gets the projection writer. No source metadata crosses over.
  db.exec(
    readFileSync(
      new URL(
        "../database/migrations/public/0002_approved_facts.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const binding = adapter(db);
  Object.defineProperty(binding, "replaceFacts", {
    value(facts) {
      db.exec("DELETE FROM approved_facts");
      db.exec("BEGIN");
      try {
        const put = db.prepare("INSERT INTO approved_facts VALUES(?,?,?)");
        for (const fact of facts) put.run(fact.id, fact.title, fact.text);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  });
  return binding;
}
function adapter(db) {
  return {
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
        first: async () => statement.get() ?? null,
        all: async () => ({ results: statement.all() }),
        run: () => statement.run(),
        bind(...values) {
          const args = values.map((v) =>
            v instanceof ArrayBuffer ? new Uint8Array(v) : v,
          );
          return {
            run: () => statement.run(...args),
            all: async () => ({ results: statement.all(...args) }),
            first: async () => statement.get(...args) ?? null,
          };
        },
      };
    },
  };
}
