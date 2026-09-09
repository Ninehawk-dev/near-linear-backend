import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { connectDb, disconnectDb } from "../src/config/db";
import { createSession } from "../src/modules/auth/service";
import { TeamModel } from "../src/modules/teams";

/**
 * Phase 7 acceptance test (docs/IMPLEMENTATION_PLAN.md task 4): a duplicate team key, case
 * insensitive, is rejected with a clean message through the generic mutation engine — not an
 * opaque "Internal error processing transaction" from an uncaught Mongo duplicate-key error.
 */

const WORKSPACE_ID = "ws-synquic";
const ADMIN_USER_ID = "u-yk";

describe("mutation engine: Team key uniqueness (case-insensitive, per workspace)", () => {
  const app = createApp();
  let cookie: string;
  const createdTeamIds: string[] = [];

  beforeAll(async () => {
    await connectDb();
    const issued = await createSession(ADMIN_USER_ID, WORKSPACE_ID, { userAgent: "vitest" });
    cookie = `access_token=${issued.accessToken}`;
  });

  afterAll(async () => {
    await TeamModel.deleteMany({ id: { $in: createdTeamIds } });
    await disconnectDb();
  });

  function teamPayload(key: string) {
    const id = randomUUID();
    createdTeamIds.push(id);
    return {
      id,
      key,
      name: `Team ${key}`,
      icon: "Team",
      color: "#000000",
      sortOrder: 999,
      cyclesEnabled: false,
      triageEnabled: false,
      issueCounter: 1,
      memberIds: [ADMIN_USER_ID],
    };
  }

  function createTeam(payload: Record<string, unknown>) {
    return request(app)
      .post("/api/sync/mutation")
      .set("Cookie", cookie)
      .send({
        clientId: "vitest-team-uniqueness",
        transactions: [
          {
            id: randomUUID(),
            kind: "create",
            modelName: "Team",
            modelId: payload.id,
            payload,
            batchIndex: 0,
            createdAt: new Date().toISOString(),
            status: "executing",
          },
        ],
      });
  }

  it("rejects a case-insensitive duplicate key with a clean message, as a 200", async () => {
    const key = `ZZ${randomUUID().slice(0, 4).toUpperCase()}`;
    const first = await createTeam(teamPayload(key));
    expect(first.body.ok).toBe(true);

    // Same key, different case — the collation index (Phase 1) treats these as identical.
    const second = await createTeam(teamPayload(key.toLowerCase()));
    expect(second.status).toBe(200); // never a 500, and never an opaque "Internal error"
    expect(second.body.ok).toBe(false);
    const [message] = Object.values(second.body.rejected) as string[];
    expect(message).toContain("already in use in this workspace");
    expect(message).not.toContain("Internal error");
  });
});
