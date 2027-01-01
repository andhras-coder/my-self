import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";

import worker, { login } from "../../workers/owner/src/index.ts";
import { localControl } from "../../scripts/local-control.mjs";

const origin = "http://localhost:15938";
const server = spawn(process.execPath, ["scripts/owner-api.mjs"], {
  windowsHide: true,
  stdio: ["ignore", "pipe", "inherit"],
  env: {
    ...process.env,
    APP_ENV: "development",
    OWNER_ORIGIN: origin,
    OWNER_FIREBASE_UID: "demo",
    FIREBASE_API_KEY: "test",
    FIREBASE_PROJECT_ID: "demo",
    OWNER_SESSION_HMAC_SECRET: crypto.randomUUID(),
    OWNER_CSRF_SECRET: crypto.randomUUID(),
  },
});
let browser;
try {
  await once(server.stdout, "data", { signal: AbortSignal.timeout(6000) });
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1280, height: 1024 },
  });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() === 404) errors.push(r.url());
  });
  let status = 401;
  const { db, binding } = localControl("fixed");
  const env = {
    CONTROL_DB: binding,
    OWNER_ORIGIN: origin,
    OWNER_FIREBASE_UID: "fixed",
    OWNER_CSRF_SECRET: crypto.randomUUID(),
    OWNER_SESSION_HMAC_SECRET: crypto.randomUUID(),
    FIREBASE_PROJECT_ID: "demo",
    FIREBASE_API_KEY: "test",
  };
  await page.route("**/api/v1/owner/auth/**", async (route) => {
    const input = route.request();
    const req = new Request(input.url(), {
      method: input.method(),
      headers: await input.allHeaders(),
      body: input.postData(),
    });
    if (input.url().endsWith("/login")) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (status === 429)
        return route.fulfill({
          status,
          json: {},
          headers: { "Retry-After": "1" },
        });
    }
    const r = input.url().endsWith("/login")
      ? await login(req, env, async () => (status === 200 ? "fixed" : null))
      : await worker.fetch(req, env);
    await route.fulfill({
      status: r.status,
      headers: Object.fromEntries(r.headers),
      body: await r.text(),
    });
  });
  await page.goto(origin);
  await page.getByText("Welcome back").waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(tmpdir(), "owner-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: join(tmpdir(), "owner-mobile.png") });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.getByLabel("Email address").fill("owner@example.invalid");
  await page.locator("#password").fill("synthetic");
  await page.getByLabel("Show password").click();
  assert.equal(await page.locator("#password").getAttribute("type"), "text");
  const submit = page.locator(".submit");
  await submit.click();
  await page.getByText("Signing in…").waitFor();
  await page.getByText(/incorrect/).waitFor();
  status = 429;
  await submit.click();
  await page.getByText(/Too many/).waitFor();
  assert.ok(await submit.isDisabled());
  status = 200;
  await submit.click();
  const active = page.getByText("Active session", { exact: true });
  await active.waitFor();
  await page.reload();
  await active.waitFor();
  await page.screenshot({ path: join(tmpdir(), "session-mobile.png") });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: join(tmpdir(), "session-desktop.png") });
  const dialog = page.getByRole("dialog");
  const button = (target, name) =>
    target.getByRole("button", { name, exact: true });
  await button(page.locator("article"), "Sign out").click();
  await button(dialog, "Cancel").click();
  db.prepare("UPDATE owner_sessions SET idle_expires_at=?").run(
    Date.now() + 90000,
  );
  await page.reload();
  await button(dialog, "Stay signed in").click();
  await dialog.waitFor({ state: "hidden" });
  assert.ok(
    db.prepare("SELECT idle_expires_at FROM owner_sessions").get()
      .idle_expires_at >
      Date.now() + 1700000,
  );
  await button(page.locator("article"), "Sign out").click();
  await button(dialog, "Sign out").click();
  await page.getByText("You’ve been signed out").waitFor();
  async function again() {
    await page.getByLabel("Email address").fill("owner@example.invalid");
    await page.locator("#password").fill("synthetic");
    await submit.click();
    await active.waitFor();
  }
  await again();
  await page.getByLabel("Owner account").click();
  await button(page.locator(".account"), "Sign out from all devices").click();
  await button(dialog, "Sign out everywhere").click();
  await page.getByText("You’ve been signed out").waitFor();
  await again();
  db.exec("UPDATE owner_accounts SET auth_epoch=auth_epoch+1");
  await page.reload();
  await page.getByText(/session has been revoked/).waitFor();
  await again();
  db.exec("UPDATE owner_sessions SET idle_expires_at=created_at+1");
  await page.reload();
  await page.getByText("Session expired", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("FR-001 and FR-002 browser checks passed");
} finally {
  server.kill();
  await browser?.close();
}
