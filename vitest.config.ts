import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    // Test files run concurrently by default, each opening its own connection and hammering the
    // same shared (free-tier) Atlas cluster — a multi-step flow like signup (several sequential
    // round trips: user lookup, create, RBAC seeding, session creation) can occasionally exceed
    // vitest's 5s default under that contention even though any single test is fast in isolation.
    // Phase 12 pushed the suite to 18 files. Past ~17, running the full suite reproducibly timed
    // out a subset of files' beforeAll hooks (confirmed NOT a code bug: the same failing files
    // pass instantly and reliably when run alone or in a small group). `connectDb` retries a
    // failed connection attempt with `serverSelectionTimeoutMS: 5000` + a 3s sleep between
    // attempts — under the connection-storm of ~18 files' beforeAll hooks firing near-simultaneously
    // against one free-tier Atlas cluster, a single connect attempt occasionally needs more than
    // one retry round, which by itself can exceed a 15s hookTimeout. Bumped to 30s (matches the
    // retry loop's own per-attempt cost) and capped concurrent file workers so peak simultaneous
    // connection attempts stays bounded as the suite keeps growing.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    poolOptions: {
      threads: { maxThreads: 8 },
    },
    // NODE_ENV only — MONGODB_URI/APP_ORIGIN/COOKIE_DOMAIN come from `.env` (dotenv, loaded by
    // src/config/env.ts) so DB-touching tests use the same real MongoDB every other script does.
    // There's no local mongod available in this environment (see docs/IMPLEMENTATION_PLAN.md
    // Phase 0 notes) — `.env`'s MONGODB_URI must point at a real replica-set MongoDB (Atlas is
    // fine) for any test that imports config/db.ts.
    env: {
      NODE_ENV: "test",
    },
  },
});
