import test from "node:test";
import assert from "node:assert/strict";
import { localControl } from "../../scripts/local-control.mjs";

import { login } from "../../workers/owner/src/index.ts";

const origin = "https://owner.example.invalid";
const form = { email: "test@example.invalid", password: "synthetic" };
function setup() {
  const { db, binding } = localControl("fixed");
  db.exec("UPDATE owner_accounts SET auth_epoch=3");
  const env = {
    OWNER_ORIGIN: origin,
    OWNER_FIREBASE_UID: "fixed",
    FIREBASE_PROJECT_ID: "demo",
    FIREBASE_API_KEY: "test",
    OWNER_SESSION_HMAC_SECRET: crypto.randomUUID(),
    OWNER_CSRF_SECRET: crypto.randomUUID(),
    CONTROL_DB: binding,
  };
  function post(uid, data = form, from = origin, path = "login") {
    const req = new Request(origin + "/api/v1/owner/auth/" + path, {
      method: "POST",
      headers: { Origin: from, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    return login(req, env, async () => uid);
  }
  return { db, post, env };
}
test("FR-001 issues one opaque owner session and stores only a digest", async () => {
  const { db, post } = setup();
  const res = await post("fixed");
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie");
  assert.match(
    cookie,
    /^__Host-mys_owner=.+; Path=\/; HttpOnly; Secure; SameSite=Strict/,
  );
  const body = await res.json();
  assert.ok(body.csrfToken);
  assert.deepEqual(Object.keys(body).sort(), [
    "absoluteExpiresAt",
    "csrfToken",
    "idleExpiresAt",
  ]);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const row = db.prepare("SELECT * FROM owner_sessions").get();
  assert.equal(row.auth_epoch, 3);
  assert.equal(row.token_digest.length, 32);
  assert.equal(row.idle_expires_at - row.created_at, 1800000);
  assert.equal(row.absolute_expires_at - row.created_at, 28800000);
});
test("FR-001 identical denial for bad password, wrong UID and disabled owner", async () => {
  const { db, post } = setup();
  const failed = await post(null),
    other = await post("another");
  db.exec("UPDATE owner_accounts SET enabled=0");
  const disabled = await post("fixed");
  const messages = [];
  for (const res of [failed, other, disabled]) {
    assert.equal(res.status, 401);
    assert.equal(res.headers.has("set-cookie"), false);
    messages.push(await res.text());
  }
  assert.equal(new Set(messages).size, 1);
  assert.equal(db.prepare("SELECT count(*) n FROM owner_sessions").get().n, 0);
});
test("FR-001 rejects origin mismatch, UID injection, oversize and registration", async () => {
  const { post } = setup();
  assert.equal(
    (await post("fixed", form, "https://other.invalid")).status,
    403,
  );
  assert.equal((await post("fixed", { ...form, uid: "fixed" })).status, 400);
  assert.equal(
    (await post("fixed", { ...form, password: "x".repeat(9000) })).status,
    413,
  );
  assert.equal((await post("fixed", form, origin, "signup")).status, 404);
});
test("FR-001 throttles before authentication", async () => {
  const { post } = setup();
  const now = Date.now;
  Date.now = () => 180000;
  try {
    for (let i = 0; i < 5; i++) assert.equal((await post(null)).status, 401);
    const blocked = await post("fixed");
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get("retry-after"), "60");
  } finally {
    Date.now = now;
  }
});
test("FR-001 invalid configuration fails closed", async () => {
  const { env, post } = setup();
  env.OWNER_CSRF_SECRET = "";
  assert.equal((await post("fixed")).status, 503);
});

test("FR-001 Firebase password failure and malformed tokens never issue cookies", async (t) => {
  const { env } = setup();
  const responses = [
    Response.json(
      { error: { message: "INVALID_LOGIN_CREDENTIALS" } },
      { status: 400 },
    ),
    Response.json({ localId: "fixed", idToken: "invalid" }),
  ];
  const provider = t.mock.method(globalThis, "fetch", async () =>
    responses.shift(),
  );
  for (const expected of [401, 503]) {
    const req = new Request(origin + "/api/v1/owner/auth/login", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const response = await login(req, env);
    assert.equal(response.status, expected);
    assert.equal(response.headers.has("set-cookie"), false);
    assert.ok(!(await response.text()).includes(form.password));
  }
  assert.equal(provider.mock.callCount(), 2);
});

async function client(fixture) {
  const result = await fixture.post("fixed");
  assert.equal(result.status, 200);
  const cookie = result.headers.get("set-cookie").split(";")[0];
  const { csrfToken } = await result.json();
  return async (action = "session", extra = {}) => {
    const { default: worker } =
      await import("../../workers/owner/src/index.ts");
    const request = new Request(origin + "/api/v1/owner/auth/" + action, {
      method: action === "session" ? "GET" : "POST",
      headers: { cookie, origin, "X-CSRF-Token": csrfToken, ...extra },
    });
    return worker.fetch(request, fixture.env);
  };
}

test("FR-002 logout blocks replay and leaves another device active", async () => {
  const fixture = setup();
  const a = await client(fixture),
    b = await client(fixture);
  assert.equal((await a()).status, 200);
  const result = await a("logout");
  assert.equal(result.status, 204);
  assert.match(result.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await a()).status, 401);
  assert.equal((await a("session/activity")).status, 401);
  assert.equal((await a("sessions/revoke-all")).status, 401);
  assert.equal((await b()).status, 200);
});

test("FR-002 revoke-all invalidates old epochs and permits fresh login", async () => {
  const fixture = setup();
  const a = await client(fixture),
    b = await client(fixture);
  assert.equal((await a("sessions/revoke-all")).status, 204);
  for (const device of [a, b]) {
    const r = await device();
    assert.equal(r.status, 401);
    assert.equal((await r.json()).code, "SESSION_REVOKED");
  }
  const fresh = await client(fixture);
  assert.equal((await fresh()).status, 200);
  fixture.db.exec("UPDATE owner_accounts SET enabled=0");
  assert.equal((await fresh()).status, 401);
});

test("FR-002 rejects forged requests and missing or malformed cookies", async () => {
  const device = await client(setup());
  for (const action of ["logout", "session/activity", "sessions/revoke-all"]) {
    assert.equal(
      (await device(action, { origin: "https://other.invalid" })).status,
      403,
    );
    assert.equal((await device(action, { "X-CSRF-Token": "" })).status, 403);
    assert.equal(
      (await device(action, { "X-CSRF-Token": btoa("x".repeat(32)) })).status,
      403,
    );
  }
  for (const cookie of [
    "",
    "__Host-mys_owner=bad",
    "__Host-mys_owner=" + "a".repeat(72),
  ]) {
    assert.equal((await device("session", { cookie })).status, 401);
  }
  assert.equal((await device()).status, 200);
});

test("FR-002 status checks do not postpone idle expiry", async (t) => {
  const fixture = setup();
  const device = await client(fixture);
  const deadline = Date.parse((await (await device()).json()).idleExpiresAt);
  const clock = t.mock.method(Date, "now", () => deadline - 1);
  assert.equal((await device()).status, 200);
  clock.mock.mockImplementation(() => deadline);
  assert.equal((await (await device()).json()).code, "SESSION_EXPIRED");
  assert.equal((await device("session/activity")).status, 401);
});

test("FR-002 activity extends idle time but cannot exceed absolute expiry", async (t) => {
  const device = await client(setup());
  const first = await (await device()).json();
  const absolute = Date.parse(first.absoluteExpiresAt);
  let now = Date.parse(first.createdAt);
  t.mock.method(Date, "now", () => now);
  for (let i = 1; i <= 19; i++) {
    now += 25 * 60000;
    const response = await device("session/activity");
    assert.equal(response.status, 200);
    assert.equal(
      Date.parse((await response.json()).idleExpiresAt),
      Math.min(now + 1800000, absolute),
    );
  }
  now = absolute;
  assert.equal((await device()).status, 401);
  assert.equal((await device("session/activity")).status, 401);
});

test("FR-002 revoke-all blocks in-flight sign-in", async () => {
  const fixture = setup();
  const device = await client(fixture);
  const request = new Request(origin + "/api/v1/owner/auth/login", {
    method: "POST",
    headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify(form),
  });
  let revoked;
  const result = await login(request, fixture.env, async () => {
    revoked = await device("sessions/revoke-all");
    return "fixed";
  });
  assert.equal(revoked.status, 204);
  assert.equal(result.status, 401);
  assert.equal(result.headers.has("set-cookie"), false);
});
