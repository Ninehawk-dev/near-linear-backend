import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { connectDb, disconnectDb } from "../src/config/db";
import { RoleAssignmentModel } from "../src/core/authz";
import { AuthCredentialModel } from "../src/modules/auth/credentialModel";
import { SessionModel } from "../src/modules/auth/model";
import { UserModel } from "../src/modules/users";

/**
 * Phase 3b acceptance tests (docs/IMPLEMENTATION_PLAN.md) — email + password, per the user's
 * explicit override of the original OTP/Google plan. Uses a disposable, uniquely-generated email
 * so it never collides with seeded dev users, and cleans up everything it creates.
 */

const TEST_EMAIL = `phase3b-${randomUUID()}@example.test`;
const TEST_PASSWORD = "correct horse battery staple";

function extractCookie(res: request.Response, name: string): string {
  const setCookie = (res.headers["set-cookie"] ?? []) as unknown as string[];
  const line = setCookie.find((c) => c.startsWith(`${name}=`));
  if (!line) throw new Error(`Expected a Set-Cookie for ${name}, got: ${setCookie.join(" | ")}`);
  return line.split(";")[0]!.split("=")[1]!;
}

describe("auth: email + password login (Phase 3b)", () => {
  const app = createApp();

  beforeAll(async () => {
    await connectDb();
  });

  afterAll(async () => {
    const user = await UserModel.findOne({ email: TEST_EMAIL }).lean<{ id: string } | null>();
    if (user) {
      await Promise.all([
        AuthCredentialModel.deleteMany({ userId: user.id }),
        SessionModel.deleteMany({ userId: user.id }),
        RoleAssignmentModel.deleteMany({ userId: user.id }),
        UserModel.deleteOne({ id: user.id }),
      ]);
    }
    await disconnectDb();
  });

  it("signs up, creating a real account and a real session with usable cookies", async () => {
    const res = await request(app)
      .post("/auth/signup")
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD, name: "Phase 3b Test" });

    expect(res.status).toBe(201);
    expect(res.body.data.user).toMatchObject({ email: TEST_EMAIL, name: "Phase 3b Test" });
    expect(res.body.data.workspace).toBeTruthy();

    const accessToken = extractCookie(res, "access_token");
    const meRes = await request(app).get("/auth/me").set("Cookie", `access_token=${accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe(TEST_EMAIL);
    // Phase 5: a fresh signup gets a real "member" role_assignment, not just the display-only
    // `role` field — so /auth/me's permissions are non-empty from the very first login.
    expect(meRes.body.data.permissions).toEqual(
      expect.arrayContaining(["issue:create", "comment:create"]),
    );
    expect(meRes.body.data.permissions).not.toContain("admin:users:manage");

    const stored = await UserModel.findOne({ email: TEST_EMAIL }).lean();
    expect(stored).not.toBeNull();
    const credential = await AuthCredentialModel.findOne({ userId: (stored as { id: string }).id }).lean();
    expect(credential).not.toBeNull();
    // The plaintext password must never be recoverable from what's stored.
    expect((credential as { passwordHash: string }).passwordHash).not.toContain(TEST_PASSWORD);
  });

  it("rejects a second signup with the same email", async () => {
    const res = await request(app)
      .post("/auth/signup")
      .send({ email: TEST_EMAIL, password: "a different password 123" });
    expect(res.status).toBe(409);
  });

  it("logs in with the correct password and issues usable cookies", async () => {
    const res = await request(app).post("/auth/login").send({ email: TEST_EMAIL, password: TEST_PASSWORD });
    expect(res.status).toBe(200);

    const accessToken = extractCookie(res, "access_token");
    const meRes = await request(app).get("/auth/me").set("Cookie", `access_token=${accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe(TEST_EMAIL);
  });

  it("rejects a wrong password and an unknown email identically", async () => {
    const wrongPassword = await request(app)
      .post("/auth/login")
      .send({ email: TEST_EMAIL, password: "definitely not it" });
    const unknownEmail = await request(app)
      .post("/auth/login")
      .send({ email: `nobody-${randomUUID()}@example.test`, password: TEST_PASSWORD });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe("invalid_credentials");
    expect(unknownEmail.body.error.code).toBe("invalid_credentials");
    expect(wrongPassword.body.error.message).toBe(unknownEmail.body.error.message);
  });

  it("stubs passkey and SAML as 501, with no Google/OAuth route at all", async () => {
    const challenge = await request(app).post("/auth/passkey/challenge");
    const verify = await request(app).post("/auth/passkey/verify");
    const saml = await request(app).get("/auth/saml");
    const google = await request(app).post("/auth/google");

    expect(challenge.status).toBe(501);
    expect(verify.status).toBe(501);
    expect(saml.status).toBe(501);
    expect(google.status).toBe(404); // no route registered — dropped, not stubbed
  });
});
