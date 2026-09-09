import { Schema, model } from "mongoose";

/**
 * Password hashes live in their own collection, never on the wire `User` model
 * (src/modules/users/model.ts) — that model's documents cross back over the wire verbatim via
 * `toWireShape` (e.g. GET /auth/me), so a password hash has no business anywhere near it.
 */
const authCredentialSchema = new Schema(
  {
    userId: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true },
    createdAt: { type: Date, required: true, default: () => new Date() },
    updatedAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false },
);

export const AuthCredentialModel = model("AuthCredential", authCredentialSchema, "auth_credentials");
