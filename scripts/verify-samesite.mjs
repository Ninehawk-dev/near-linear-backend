/**
 * docs/IMPLEMENTATION_PLAN.md Phase 14, task 3 — "confirm SameSite=Lax cookie behavior actually
 * blocks a simulated cross-site fetch POST... write an actual test for this, don't just reason
 * about it." SameSite is enforced entirely by the BROWSER's cookie jar (whether to attach an
 * already-scoped-correctly cookie to an outgoing request, based on the REQUESTING PAGE's site vs.
 * the target's) — supertest/Node's fetch have no concept of "site" or a cookie jar at all, so this
 * cannot be tested without a real browser. Uses puppeteer-core + real Chrome, following this
 * project's own precedent (frontend/scripts/verify-sync.mjs).
 *
 * "Site" (for SameSite) is the registrable domain, ignoring port — `localhost:5301` and
 * `localhost:4201` are the SAME site (just different origins), so testing this needs two genuinely
 * DIFFERENT HOSTNAMES, not just different ports. `localhost` vs. `127.0.0.1` both resolve to
 * loopback but are different hostnames/sites, with no /etc/hosts changes needed.
 *
 * Uses `page.setCookie` (Chrome DevTools Protocol) to seed the exact cookie the real server would
 * set via `Set-Cookie` (host-only, `path:"/"`, `sameSite:"Lax"`) rather than performing the login
 * in-browser — sidesteps CORS entirely (this script's own static test pages are on origins the
 * backend's `cors()` config was never meant to allow, which is realistic, but would otherwise
 * confound a same-site-vs-cross-site comparison with an unrelated CORS-vs-not comparison).
 * `fetch(..., {mode:"no-cors"})` for the actual test calls, for the same reason — the OUTCOME is
 * checked via a direct DB read (did `POST /auth/logout-all` actually revoke the session?), not by
 * reading the response in JS, so CORS blocking response-reading is a non-issue either way.
 *
 * Run from the `backend/` directory: `node scripts/verify-samesite.mjs`
 * Exits 0 on success (both the cross-site block AND the same-site control worked), 1 otherwise.
 */
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import "dotenv/config";
import mongoose from "mongoose";
import puppeteer from "puppeteer-core";

const TSX_CLI = fileURLToPath(new URL("../node_modules/tsx/dist/cli.mjs", import.meta.url));
const BACKEND_PORT = 4201;
const BACKEND_URL = `http://localhost:${BACKEND_PORT}`;
const SAME_SITE_PORT = 5301; // http://localhost:5301 — same SITE as the backend (both "localhost")
const CROSS_SITE_PORT = 5302; // http://127.0.0.1:5302 — a genuinely different site

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

function log(...args) {
  console.log("[samesite]", ...args);
}

function waitForHealth(port, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const res = await fetch(`http://localhost:${port}/health`);
        if (res.ok) {
          resolve();
          return;
        }
      } catch {
        // not up yet
      }
      if (Date.now() > deadline) {
        reject(new Error(`backend on :${port} never became healthy within ${timeoutMs}ms`));
        return;
      }
      setTimeout(tick, 300);
    };
    void tick();
  });
}

function serveStaticPage(host, port) {
  const server = createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<!doctype html><title>test page</title><p>ok</p>");
  });
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, host, () => resolve(server));
  });
}

async function signupAndGetToken() {
  const email = `samesite-${randomUUID()}@example.test`;
  const res = await fetch(`${BACKEND_URL}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "samesite-test-password-123" }),
  });
  if (!res.ok) throw new Error(`signup failed: ${res.status} ${await res.text()}`);
  const setCookie = res.headers.get("set-cookie") ?? "";
  const accessToken = /access_token=([^;]+)/.exec(setCookie)?.[1];
  if (!accessToken) throw new Error("no access_token cookie in signup response");
  const body = await res.json();
  return { userId: body.data.user.id, accessToken };
}

async function findSessionRevokedAt(userId) {
  const session = await mongoose.connection.db
    .collection("sessions")
    .findOne({ userId }, { sort: { createdAt: -1 } });
  return session?.revokedAt ?? null;
}

async function main() {
  const backend = spawn(process.execPath, [TSX_CLI, "src/server.ts"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(BACKEND_PORT), NODE_ENV: "development" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  backend.stderr.on("data", (d) => process.stderr.write(`[backend ERR] ${d}`));

  let sameSiteServer;
  let crossSiteServer;
  let browser;
  let exitCode = 0;

  try {
    log("starting backend...");
    await waitForHealth(BACKEND_PORT);
    log("backend healthy.");

    sameSiteServer = await serveStaticPage("localhost", SAME_SITE_PORT);
    crossSiteServer = await serveStaticPage("127.0.0.1", CROSS_SITE_PORT);
    log(`serving same-site page at http://localhost:${SAME_SITE_PORT}, cross-site page at http://127.0.0.1:${CROSS_SITE_PORT}`);

    await mongoose.connect(process.env.MONGODB_URI);

    const chrome = CHROME_CANDIDATES.find((p) => existsSync(p));
    if (!chrome) throw new Error("No Chrome install found — set CHROME_PATH");
    browser = await puppeteer.launch({ executablePath: chrome, headless: true });

    async function tryLogoutAllFrom(origin, accessToken) {
      const page = await browser.newPage();
      await page.goto(origin, { waitUntil: "networkidle0" });
      // Seeds the EXACT cookie the real server sets via Set-Cookie (host-only "localhost",
      // path "/", SameSite=Lax) — see the file header for why this replaces an in-browser login.
      await page.setCookie({
        name: "access_token",
        value: accessToken,
        domain: "localhost",
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
        secure: false,
      });
      await page.evaluate(async (backendUrl) => {
        // mode:"no-cors" — the request still goes out (and SameSite still governs whether the
        // cookie rides along), but this script never tries to read the (likely opaque) response;
        // the outcome is verified via a direct DB read instead.
        await fetch(`${backendUrl}/auth/logout-all`, { method: "POST", mode: "no-cors", credentials: "include" }).catch(() => {});
      }, BACKEND_URL);
      await page.close();
    }

    // ---- control: same-site request MUST revoke the session ----
    log("control: same-site request to /auth/logout-all...");
    const control = await signupAndGetToken();
    await tryLogoutAllFrom(`http://localhost:${SAME_SITE_PORT}`, control.accessToken);
    await new Promise((r) => setTimeout(r, 500));
    const controlRevoked = await findSessionRevokedAt(control.userId);
    if (!controlRevoked) {
      throw new Error(
        "CONTROL FAILED: a same-site request did NOT revoke the session — the test methodology itself is broken " +
          "(if this fails, the cross-site result below can't be trusted either)",
      );
    }
    log("control PASSED: same-site request revoked the session, as expected.");

    // ---- the actual test: cross-site request must NOT revoke the session ----
    log("test: cross-site request (http://127.0.0.1 -> http://localhost) to /auth/logout-all...");
    const test = await signupAndGetToken();
    await tryLogoutAllFrom(`http://127.0.0.1:${CROSS_SITE_PORT}`, test.accessToken);
    await new Promise((r) => setTimeout(r, 500));
    const testRevoked = await findSessionRevokedAt(test.userId);
    if (testRevoked) {
      throw new Error(
        "SECURITY FAILURE: a cross-site request revoked the session — SameSite=Lax did NOT block it. " +
          "Check modules/auth/cookies.ts's sameSite setting and this deployment's actual cookie scoping.",
      );
    }
    log("PASSED: cross-site request did NOT revoke the session — SameSite=Lax blocked it, as expected.");

    log("RESULT: PASS — SameSite=Lax genuinely blocks a simulated cross-site mutation.");

    await mongoose.connection.db.collection("users").deleteMany({ id: { $in: [control.userId, test.userId] } });
    await mongoose.connection.db.collection("sessions").deleteMany({ userId: { $in: [control.userId, test.userId] } });
    await mongoose.connection.db.collection("workspace_memberships").deleteMany({ userId: { $in: [control.userId, test.userId] } });
    await mongoose.connection.db.collection("role_assignments").deleteMany({ userId: { $in: [control.userId, test.userId] } });
    await mongoose.connection.db.collection("auth_credentials").deleteMany({ userId: { $in: [control.userId, test.userId] } });
  } catch (err) {
    console.error("[samesite] RESULT: FAIL —", err instanceof Error ? err.message : err);
    exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (sameSiteServer) sameSiteServer.close();
    if (crossSiteServer) crossSiteServer.close();
    await mongoose.disconnect().catch(() => {});
    if (process.platform === "win32" && backend.pid) {
      try {
        execFileSync("taskkill", ["/PID", String(backend.pid), "/T", "/F"], { stdio: "ignore" });
      } catch {
        // already exited
      }
    } else {
      backend.kill();
    }
  }
  process.exit(exitCode);
}

void main();
