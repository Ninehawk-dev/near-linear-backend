import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { connectDb, disconnectDb } from "../src/config/db";
import { SyncActionModel } from "../src/core/sync-engine/models";
import { createSession } from "../src/modules/auth/service";
import { IssueModel } from "../src/modules/issues";

/** Phase 8, task 6: reactions/attachments hygiene enforced server-side, not just trusted from the client. */

const WORKSPACE_ID = "ws-synquic";
const ADMIN_USER_ID = "u-yk";
const TEAM_ID = "t-trendzo";
const BACKLOG_STATE_ID = "state-trendzo-backlog";

describe("issues: reactions/attachments hygiene (Phase 8)", () => {
  const app = createApp();
  let cookie: string;
  const createdIssueIds: string[] = [];

  beforeAll(async () => {
    await connectDb();
    const issued = await createSession(ADMIN_USER_ID, WORKSPACE_ID, { userAgent: "vitest" });
    cookie = `access_token=${issued.accessToken}`;
  });

  afterAll(async () => {
    await Promise.all([
      IssueModel.deleteMany({ id: { $in: createdIssueIds } }),
      SyncActionModel.deleteMany({ modelId: { $in: createdIssueIds } }),
    ]);
    await disconnectDb();
  });

  function basePayload(extra: Record<string, unknown>) {
    const id = randomUUID();
    createdIssueIds.push(id);
    return {
      id,
      identifier: `HYG-${id.slice(0, 6)}`,
      number: 1,
      teamId: TEAM_ID,
      title: "Hygiene test issue",
      stateId: BACKLOG_STATE_ID,
      priority: 0,
      creatorId: ADMIN_USER_ID,
      labelIds: [],
      subscriberIds: [],
      sortOrder: 1000,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...extra,
    };
  }

  function createIssue(payload: Record<string, unknown>) {
    return request(app)
      .post("/api/sync/mutation")
      .set("Cookie", cookie)
      .send({
        clientId: "vitest-hygiene",
        transactions: [
          {
            id: randomUUID(),
            kind: "create",
            modelName: "Issue",
            modelId: payload.id,
            payload,
            batchIndex: 0,
            createdAt: new Date().toISOString(),
            status: "executing",
          },
        ],
      });
  }

  it("drops an empty reaction bucket instead of storing it", async () => {
    const payload = basePayload({
      reactions: [
        { emoji: "👍", userIds: ["u-yk"] },
        { emoji: "🎉", userIds: [] }, // must be dropped
      ],
    });
    const res = await createIssue(payload);
    expect(res.body.ok).toBe(true);

    const stored = await IssueModel.findOne({ workspaceId: WORKSPACE_ID, id: payload.id }).lean();
    expect((stored as any).reactions).toEqual([{ emoji: "👍", userIds: ["u-yk"] }]);
  });

  it("rejects an attachment whose dataUrl exceeds the inline byte limit", async () => {
    // ~1.34MB of base64 payload decodes to > 1,000,000 bytes.
    const oversizedPayload = "A".repeat(1_400_000);
    const payload = basePayload({
      attachments: [
        {
          id: randomUUID(),
          name: "too-big.png",
          size: 1_400_000,
          type: "image/png",
          dataUrl: `data:image/png;base64,${oversizedPayload}`,
        },
      ],
    });

    const res = await createIssue(payload);
    expect(res.status).toBe(200); // never a 500
    expect(res.body.ok).toBe(false);
    const [message] = Object.values(res.body.rejected) as string[];
    expect(message).toContain("exceeds the 1000000-byte inline limit");

    const stored = await IssueModel.findOne({ workspaceId: WORKSPACE_ID, id: payload.id }).lean();
    expect(stored).toBeNull(); // the whole create was rejected, nothing partially landed
  });

  it("accepts an attachment within the inline byte limit", async () => {
    const smallPayload = "A".repeat(1000);
    const payload = basePayload({
      attachments: [
        {
          id: randomUUID(),
          name: "small.png",
          size: 750,
          type: "image/png",
          dataUrl: `data:image/png;base64,${smallPayload}`,
        },
      ],
    });

    const res = await createIssue(payload);
    expect(res.body.ok).toBe(true);
  });
});
