import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { connectDb, disconnectDb } from "../src/config/db";
import { createSession } from "../src/modules/auth/service";
import { SessionModel } from "../src/modules/auth/model";

/**
 * Phase 3 acceptance tests (docs/IMPLEMENTATION_PLAN.md). Login methods don't exist until Phase
 * 3b, so "logging in" here means calling service.ts:createSession directly — exactly how a Phase
 * 3b login handler will use it. Everything after that (refresh/logout/sessions) goes through real
 * HTTP via supertest, since those routes are this phase's actual deliverable.
 */

const TEST_USER_ID = "u-yk"; // seeded by npm run seed (backend/src/seed/fixtures.ts)
const TEST_WORKSPACE_ID = "ws-synquic";

function cookieHeader(pairs: Record<string, string>): string {
  return Object.entries(pairs)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

/** Pulls a named cookie's new value out of a response's Set-Cookie headers. */
function extractCookie(res: request.Response, name: string): string {
  const setCookie = (res.headers["set-cookie"] ?? []) as unknown as string[];
  const line = setCookie.find((c) => c.startsWith(`${name}=`));
  if (!line) throw new Error(`Expected a Set-Cookie for ${name}, got: ${setCookie.join(" | ")}`);
  return line.split(";")[0]!.split("=")[1]!;
}

describe("auth: tokens & session store", () => {
  const app = createApp();

  beforeAll(async () => {
    await connectDb();
  });

  // Other test files (syncEngine.*.test.ts, authz.*.test.ts) also create sessions for the shared
  // seeded admin ("u-yk") and run concurrently (vitest runs test files in parallel by default).
  // Cleanup here must therefore only ever delete the EXACT session documents *this* file created
  // — never a blanket `{ userId: TEST_USER_ID }` sweep, which would delete another concurrently
  // running file's still-in-use u-yk session out from under it.
  const ownSessionIds: string[] = [];
  function trackSession(sessionId: string): string {
    ownSessionIds.push(sessionId);
    return sessionId;
  }

  afterAll(async () => {
    await SessionModel.deleteMany({ _id: { $in: ownSessionIds } });
    await disconnectDb();
  });

  // Same reasoning as above, one level further: `POST /auth/logout-all` revokes *every* session
  // for a userId with no workspace/run scoping at all, so even tracking-and-deleting our own
  // session IDs isn't enough for the one test that calls it — it needs an identity nothing else
  // in the suite ever touches, not just session documents nothing else owns.
  function disposableUserId(): string {
    return randomUUID();
  }

  it("login -> refresh -> logout -> refresh again fails", async () => {
    const issued = await createSession(TEST_USER_ID, TEST_WORKSPACE_ID, {
      userAgent: "vitest",
      ip: "127.0.0.1",
    });
    trackSession(issued.sessionId);

    const refreshRes = await request(app)
      .post("/auth/refresh")
      .set("Cookie", cookieHeader({ refresh_token: issued.refreshToken }));
    expect(refreshRes.status).toBe(200);
    const rotatedRefreshToken = extractCookie(refreshRes, "refresh_token");
    const rotatedAccessToken = extractCookie(refreshRes, "access_token");
    expect(rotatedRefreshToken).not.toBe(issued.refreshToken);

    const logoutRes = await request(app)
      .post("/auth/logout")
      .set("Cookie", cookieHeader({ access_token: rotatedAccessToken }));
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.data.loggedOut).toBe(true);

    const secondRefreshRes = await request(app)
      .post("/auth/refresh")
      .set("Cookie", cookieHeader({ refresh_token: rotatedRefreshToken }));
    expect(secondRefreshRes.status).toBe(401);
  });

  it("revoking one session doesn't affect another; logout-all revokes both", async () => {
    const isolatedUserId = disposableUserId();
    const deviceA = await createSession(isolatedUserId, TEST_WORKSPACE_ID, { userAgent: "device-A" });
    const deviceB = await createSession(isolatedUserId, TEST_WORKSPACE_ID, { userAgent: "device-B" });
    trackSession(deviceA.sessionId);
    trackSession(deviceB.sessionId);

    // Device A revokes itself via DELETE /auth/sessions/:id.
    const revokeRes = await request(app)
      .delete(`/auth/sessions/${deviceA.sessionId}`)
      .set("Cookie", cookieHeader({ access_token: deviceA.accessToken }));
    expect(revokeRes.status).toBe(200);

    // Device B should be unaffected and still see itself (not A) in the active list.
    const sessionsRes = await request(app)
      .get("/auth/sessions")
      .set("Cookie", cookieHeader({ access_token: deviceB.accessToken }));
    expect(sessionsRes.status).toBe(200);
    const ids = sessionsRes.body.data.map((s: { id: string }) => s.id);
    expect(ids).toContain(deviceB.sessionId);
    expect(ids).not.toContain(deviceA.sessionId);

    // A's refresh token is already dead.
    const refreshAsA = await request(app)
      .post("/auth/refresh")
      .set("Cookie", cookieHeader({ refresh_token: deviceA.refreshToken }));
    expect(refreshAsA.status).toBe(401);

    // logout-all (called as B) kills every session for this user, including B itself.
    const logoutAllRes = await request(app)
      .post("/auth/logout-all")
      .set("Cookie", cookieHeader({ access_token: deviceB.accessToken }));
    expect(logoutAllRes.status).toBe(200);

    const refreshAsB = await request(app)
      .post("/auth/refresh")
      .set("Cookie", cookieHeader({ refresh_token: deviceB.refreshToken }));
    expect(refreshAsB.status).toBe(401);
  });

  it("replaying an already-rotated refresh token revokes the whole family", async () => {
    const issued = await createSession(TEST_USER_ID, TEST_WORKSPACE_ID, { userAgent: "device-C" });
    trackSession(issued.sessionId);

    const firstRefresh = await request(app)
      .post("/auth/refresh")
      .set("Cookie", cookieHeader({ refresh_token: issued.refreshToken }));
    expect(firstRefresh.status).toBe(200);
    const secondGenerationToken = extractCookie(firstRefresh, "refresh_token");

    // Replay the ORIGINAL (now rotated-away) token — this is the theft signal.
    const replayRes = await request(app)
      .post("/auth/refresh")
      .set("Cookie", cookieHeader({ refresh_token: issued.refreshToken }));
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe("refresh_token_reused");

    // The legitimate second-generation token is now ALSO dead — the whole family was revoked,
    // not just the replayed token.
    const afterCompromise = await request(app)
      .post("/auth/refresh")
      .set("Cookie", cookieHeader({ refresh_token: secondGenerationToken }));
    expect(afterCompromise.status).toBe(401);

    const session = await SessionModel.findById(issued.sessionId);
    expect(session?.revokedAt).toBeTruthy();
    expect(session?.revokedReason).toBe("refresh token reuse detected");
  });

  it("GET /auth/me returns the user, workspace, and the real RBAC/ABAC permissions (Phase 5)", async () => {
    const issued = await createSession(TEST_USER_ID, TEST_WORKSPACE_ID, { userAgent: "device-D" });
    trackSession(issued.sessionId);

    const res = await request(app)
      .get("/auth/me")
      .set("Cookie", cookieHeader({ access_token: issued.accessToken }));

    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ id: TEST_USER_ID });
    expect(res.body.data.workspace).toMatchObject({ id: TEST_WORKSPACE_ID });
    // TEST_USER_ID ("u-yk") is the seeded admin — seed.ts (Phase 5) assigns it the admin system
    // role, so this is real, live-resolved RBAC/ABAC output, not the old pre-Phase-5 stub.
    expect(res.body.data.permissions).toEqual(expect.arrayContaining(["issue:create", "admin:users:manage"]));
    // Server-internal fields must never leak onto the wire.
    expect(res.body.data.user._id).toBeUndefined();
    expect(res.body.data.user.workspaceId).toBeUndefined();
  });

  it("rejects an unauthenticated request to a protected route with a machine-readable code", async () => {
    const res = await request(app).get("/auth/me");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("access_token_missing");
  });
});
