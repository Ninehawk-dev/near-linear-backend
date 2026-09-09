/**
 * docs/IMPLEMENTATION_PLAN.md Phase 14, task 2 — proves the horizontal-scaling properties this
 * plan assumed throughout, under real concurrency across real separate processes (not just two
 * Express Router objects in one process, and not just Phase 6's single-write smoke test):
 *
 *   1. Zero duplicate `Issue.number` values when concurrent issue creates for the SAME team are
 *      split across TWO backend instances — proves `nextIssueNumber`'s atomic Mongo counter is
 *      safe across processes, not just across in-process concurrent requests.
 *   2. A client connected to `GET /api/sync/events` on instance B receives EVERY insert, including
 *      the ones created via instance A — the actual payoff of Phase 6's Change Streams choice
 *      (a broadcast-to-all-instances mechanism, not an in-process EventEmitter), verified under
 *      load rather than a single manual write.
 *
 * Run from the `backend/` directory: `node scripts/loadtest-multi-instance.mjs`
 * (spawns two real `tsx src/server.ts` child processes on ports 4101/4102, both pointed at the
 * same MONGODB_URI from .env — no separate config needed).
 *
 * Exits 0 on success, 1 on failure, with a report printed either way — meant to be a CI-style gate
 * (frontend/scripts/verify-sync.mjs is this project's precedent for a script filling that role).
 */
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import "dotenv/config";
import mongoose from "mongoose";

const TSX_CLI = fileURLToPath(new URL("../node_modules/tsx/dist/cli.mjs", import.meta.url));

const PORTS = [4101, 4102];
const CONCURRENCY = 50;
const VERBOSE = process.env.LOADTEST_VERBOSE === "1";

function log(...args) {
  console.log("[loadtest]", ...args);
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
        reject(new Error(`instance on :${port} never became healthy within ${timeoutMs}ms`));
        return;
      }
      setTimeout(tick, 300);
    };
    void tick();
  });
}

function tx(kind, modelName, modelId, payload) {
  return {
    id: randomUUID(),
    kind,
    modelName,
    modelId,
    ...(payload ? { payload } : {}),
    batchIndex: 0,
    createdAt: new Date().toISOString(),
    status: "executing",
  };
}

async function main() {
  // Spawns `node <tsx cli entry> src/server.ts` directly — NOT `npx tsx` — so there is no shell
  // wrapper process in between. `shell:true` (needed on Windows for `npx.cmd`) leaves an orphaned
  // node process behind on cleanup: `child.kill()` only kills the shell, not the process the shell
  // spawned, so a failed/interrupted run leaks a server still listening on the port for the NEXT
  // run to collide with (found the hard way — see docs/IMPLEMENTATION_PLAN.md's Phase 14 notes).
  const children = PORTS.map((port, i) => {
    const child = spawn(process.execPath, [TSX_CLI, "src/server.ts"], {
      cwd: process.cwd(),
      env: { ...process.env, PORT: String(port), NODE_ENV: "development" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.on("data", (d) => VERBOSE && process.stdout.write(`[instance ${i} :${port}] ${d}`));
    child.stderr.on("data", (d) => process.stderr.write(`[instance ${i} :${port} ERR] ${d}`));
    return child;
  });

  let exitCode = 0;
  let cookie;
  let userId;
  let workspaceId;
  let teamId;
  let stateId;
  const issueIds = [];

  try {
    log(`starting 2 backend instances on ports ${PORTS.join(", ")}...`);
    await Promise.all(PORTS.map((p) => waitForHealth(p)));
    log("both instances healthy.");

    // ---- disposable user, real session, via instance 0's real HTTP signup ----
    const email = `loadtest-${randomUUID()}@example.test`;
    const signupRes = await fetch(`http://localhost:${PORTS[0]}/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "loadtest-password-123" }),
    });
    if (!signupRes.ok) throw new Error(`signup failed: ${signupRes.status} ${await signupRes.text()}`);
    const setCookie = signupRes.headers.get("set-cookie") ?? "";
    const accessToken = /access_token=([^;]+)/.exec(setCookie)?.[1];
    if (!accessToken) throw new Error("no access_token cookie in signup response");
    cookie = `access_token=${accessToken}`;
    const signupBody = await signupRes.json();
    userId = signupBody.data.user.id;
    workspaceId = signupBody.data.workspace.id;
    log("disposable user:", userId, "in workspace:", workspaceId);

    // A fresh signup only gets the "member" role — grant "admin" directly (team:manage,
    // issue:create, etc.) so this disposable user can create the Team/WorkflowState/Issue rows
    // this load test needs. Direct DB write since there's no HTTP path for "make myself admin".
    await mongoose.connect(process.env.MONGODB_URI);
    const adminRole = await mongoose.connection.db
      .collection("roles")
      .findOne({ workspaceId, isSystem: true, name: "admin" });
    if (!adminRole) throw new Error(`no system "admin" role found for workspace ${workspaceId}`);
    await mongoose.connection.db.collection("role_assignments").updateOne(
      { userId, roleId: adminRole._id, workspaceId },
      { $setOnInsert: { assignedAt: new Date() } },
      { upsert: true },
    );

    function mutate(port, transactions) {
      return fetch(`http://localhost:${port}/api/sync/mutation`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ clientId: `loadtest-${port}`, transactions }),
      }).then((r) => r.json());
    }

    // ---- disposable team + one backlog state, via instance 0's real mutation route ----
    teamId = randomUUID();
    const teamKey = `LT${randomUUID().slice(0, 6).toUpperCase()}`;
    const teamRes = await mutate(PORTS[0], [
      tx("create", "Team", teamId, {
        id: teamId,
        key: teamKey,
        name: "Load Test Team",
        icon: "Team",
        color: "#000000",
        sortOrder: 999,
        cyclesEnabled: false,
        triageEnabled: false,
        issueCounter: 1,
      }),
    ]);
    if (!teamRes.ok) throw new Error(`team create failed: ${JSON.stringify(teamRes)}`);

    stateId = randomUUID();
    const stateRes = await mutate(PORTS[0], [
      tx("create", "WorkflowState", stateId, {
        id: stateId,
        teamId,
        name: "Backlog",
        color: "#888888",
        category: "backlog",
        position: 0,
      }),
    ]);
    if (!stateRes.ok) throw new Error(`state create failed: ${JSON.stringify(stateRes)}`);

    const db = mongoose.connection.db;

    log(`opening GET /api/sync/events on instance :${PORTS[1]} (deliberately NOT the instance most writes below target)...`);
    const sseController = new AbortController();
    const seenInserts = new Set();
    const ssePromise = fetch(`http://localhost:${PORTS[1]}/api/sync/events?since=0`, {
      headers: { Cookie: cookie },
      signal: sseController.signal,
    })
      .then(async (res) => {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            try {
              const evt = JSON.parse(line.slice(6));
              if (evt.modelName === "Issue" && evt.action === "I") seenInserts.add(evt.data.id);
            } catch {
              // ignore the handshake/comment lines
            }
          }
        }
      })
      .catch((err) => {
        if (err.name !== "AbortError") throw err;
      });

    await new Promise((r) => setTimeout(r, 500)); // let the SSE connection establish

    log(`firing ${CONCURRENCY} concurrent Issue creates for team ${teamKey}, round-robin across both instances...`);
    for (let i = 0; i < CONCURRENCY; i++) issueIds.push(randomUUID());
    const now = new Date().toISOString();
    const results = await Promise.all(
      issueIds.map((issueId, i) => {
        const port = PORTS[i % PORTS.length];
        return mutate(port, [
          tx("create", "Issue", issueId, {
            id: issueId,
            identifier: "PENDING-0", // reallocated server-side regardless
            number: 0,
            teamId,
            title: `Load test issue ${i}`,
            stateId,
            priority: 0,
            creatorId: userId,
            labelIds: [],
            subscriberIds: [userId],
            sortOrder: 1000 + i,
            createdAt: now,
            updatedAt: now,
          }),
        ]);
      }),
    );
    const failed = results.filter((r) => !r.ok);
    if (failed.length > 0) {
      throw new Error(`${failed.length}/${CONCURRENCY} issue creates were rejected: ${JSON.stringify(failed[0])}`);
    }
    log(`all ${CONCURRENCY} issue creates accepted (ok:true).`);

    const stored = await db.collection("issues").find({ workspaceId, teamId }).toArray();
    const numbers = stored.map((row) => row.number);
    const uniqueNumbers = new Set(numbers);
    if (uniqueNumbers.size !== numbers.length) {
      throw new Error(
        `DUPLICATE Issue.number detected: ${numbers.length} issues created, only ${uniqueNumbers.size} unique numbers`,
      );
    }
    log(`PASS (1/2): all ${numbers.length} issues have unique numbers (range ${Math.min(...numbers)}-${Math.max(...numbers)}), split across 2 instances.`);

    await new Promise((r) => setTimeout(r, 2500)); // let Change Streams catch up
    sseController.abort();
    await ssePromise;
    const missing = issueIds.filter((id) => !seenInserts.has(id));
    if (missing.length > 0) {
      throw new Error(
        `SSE on instance :${PORTS[1]} missed ${missing.length}/${CONCURRENCY} inserts — cross-instance Change Streams fan-out failed under load`,
      );
    }
    log(`PASS (2/2): instance :${PORTS[1]}'s SSE stream received all ${CONCURRENCY} inserts, including the ones created via instance :${PORTS[0]}.`);

    log("RESULT: PASS — multi-instance load test succeeded.");
  } catch (err) {
    console.error("[loadtest] RESULT: FAIL —", err instanceof Error ? err.message : err, err?.cause ?? "");
    exitCode = 1;
  } finally {
    if (workspaceId) {
      try {
        await (mongoose.connection.readyState === 1 ? Promise.resolve() : mongoose.connect(process.env.MONGODB_URI));
        const db = mongoose.connection.db;
        await Promise.all([
          db.collection("issues").deleteMany({ teamId }),
          db.collection("workflow_states").deleteMany({ teamId }),
          db.collection("teams").deleteOne({ id: teamId }),
          db.collection("users").deleteMany({ id: userId }),
          db.collection("workspace_memberships").deleteMany({ userId }),
          db.collection("role_assignments").deleteMany({ userId }),
          db.collection("auth_credentials").deleteMany({ userId }),
          db.collection("sessions").deleteMany({ userId }),
          db
            .collection("sync_actions")
            .deleteMany({ modelId: { $in: [...issueIds, teamId, stateId].filter(Boolean) } }),
        ]);
        log("cleaned up disposable team/user/issues.");
      } catch (cleanupErr) {
        console.error("[loadtest] cleanup failed (non-fatal):", cleanupErr);
      }
    }
    await mongoose.disconnect().catch(() => {});
    for (const child of children) {
      // Belt-and-suspenders on Windows: /T kills the whole process tree, not just this pid, in
      // case anything spawned a further child of its own.
      if (process.platform === "win32" && child.pid) {
        try {
          execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
        } catch {
          // already exited
        }
      } else {
        child.kill();
      }
    }
  }
  process.exit(exitCode);
}

void main();
