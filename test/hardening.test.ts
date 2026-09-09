import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { connectDb, disconnectDb } from "../src/config/db";
import { logger } from "../src/core/logger";
import { IssueModel } from "../src/modules/issues";
import { sendInviteEmail } from "../src/modules/invites/mailer";

/**
 * Phase 14 acceptance tests (docs/IMPLEMENTATION_PLAN.md): rate limiting (task 1), the index
 * review (task 4), and the logging-secret-leak fix (task 5). Task 2 (multi-instance load test) and
 * task 3 (SameSite cross-site block) both need real separate processes / a real browser — neither
 * is expressible as a vitest test — see scripts/loadtest-multi-instance.mjs and
 * scripts/verify-samesite.mjs.
 */

describe("Phase 14: hardening", () => {
  beforeAll(connectDb);
  afterAll(disconnectDb);

  describe("rate limiting (task 1)", () => {
    const app = createApp();

    it("/auth/* carries a blanket rate-limit floor (RateLimit-Limit header present)", async () => {
      const res = await request(app).get("/auth/me"); // unauthenticated — 401, but still rate-limited
      expect(res.headers["ratelimit-limit"]).toBe("200");
    });

    it("/api/integrations/inbound is itself rate-limited (RateLimit-Limit header present)", async () => {
      const res = await request(app)
        .post("/api/integrations/inbound")
        .set("Content-Type", "application/json")
        .send(JSON.stringify({ provider: "slack", workspaceName: "x", channel: "x", author: "x", text: "x" }));
      expect(res.headers["ratelimit-limit"]).toBe("300");
    });

    it("trips 429 after the credential rate limit's threshold on /auth/login", async () => {
      const attempt = () =>
        request(app).post("/auth/login").send({ email: "nobody@example.test", password: "wrong-password" });

      let lastStatus = 0;
      for (let i = 0; i < 21; i++) {
        const res = await attempt();
        lastStatus = res.status;
        if (res.status === 429) break;
      }
      expect(lastStatus).toBe(429);
    }, 30_000);
  });

  describe("index review (task 4)", () => {
    it("Issue has the hot-path indexes this phase added", async () => {
      const indexes = await IssueModel.collection.indexes();
      const keySets = indexes.map((idx) => JSON.stringify(idx.key));
      expect(keySets).toContain(JSON.stringify({ workspaceId: 1, stateId: 1, sortOrder: 1 }));
      expect(keySets).toContain(JSON.stringify({ workspaceId: 1, assigneeId: 1 }));
      expect(keySets).toContain(JSON.stringify({ workspaceId: 1, projectId: 1 }));
    });
  });

  describe("logging shouldn't leak secrets (task 5)", () => {
    it("logs the raw accept link in non-production (dev/test convenience — see mailer.ts's doc comment)", async () => {
      const infoSpy = vi.spyOn(logger, "info").mockImplementation(() => logger);
      await sendInviteEmail("a@example.test", "http://app/invites/SECRET-TOKEN/accept", "Someone", false);
      expect(infoSpy).toHaveBeenCalledWith(
        expect.objectContaining({ acceptUrl: "http://app/invites/SECRET-TOKEN/accept" }),
        expect.any(String),
      );
      infoSpy.mockRestore();
    });

    it("never logs the raw accept link (or any token) in production", async () => {
      const infoSpy = vi.spyOn(logger, "info").mockImplementation(() => logger);
      const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => logger);
      await sendInviteEmail("a@example.test", "http://app/invites/SECRET-TOKEN/accept", "Someone", true);

      expect(infoSpy).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledTimes(1);
      const [loggedFields] = warnSpy.mock.calls[0]!;
      expect(JSON.stringify(loggedFields)).not.toContain("SECRET-TOKEN");

      infoSpy.mockRestore();
      warnSpy.mockRestore();
    });
  });
});
