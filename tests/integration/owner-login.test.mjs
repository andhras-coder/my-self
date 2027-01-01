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
