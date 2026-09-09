import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/** frontend/BACKEND_API.md §4.2 — UserData. `role` is display-only; RBAC/ABAC (Phase 5) is the real enforcement. */
const userSchema = wireSchema({
  email: { type: String, required: true },
  name: { type: String, required: true },
  displayName: { type: String, required: true },
  initials: { type: String, required: true },
  avatarColor: { type: String, required: true },
  avatarUrl: { type: String, required: false },
  role: { type: String, enum: ["admin", "member", "guest"], required: false },
  joinedAt: { type: String, required: false },
  title: { type: String, required: false }, // SCHEMA_VERSION 7
});

userSchema.index({ workspaceId: 1, email: 1 });

export const UserModel = model("User", userSchema, "users");
