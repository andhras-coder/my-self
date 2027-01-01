import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
  await page.route("**/api/v1/owner/auth/login", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 250));
    await route.fulfill({
      status,
      json: status === 200 ? { csrfToken: "test" } : {},
      headers: { "Retry-After": "1" },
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
  await page.getByText("Signed in", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Desktop, mobile, reveal, loading, rejection, throttling and success passed",
  );
} finally {
  server.kill();
  await browser?.close();
}
