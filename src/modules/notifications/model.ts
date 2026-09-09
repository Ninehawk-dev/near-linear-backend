import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/** frontend/BACKEND_API.md §4.12 — NotificationData. `readAt`/`snoozedUntil` toggle via ordinary update + null-to-clear. */
const notificationSchema = wireSchema({
  userId: { type: String, required: true },
  type: { type: String, required: true }, // free-form (fixtures use "welcome")
  actorId: { type: String, required: false },
  issueId: { type: String, required: false },
  title: { type: String, required: true },
  snippet: { type: String, required: false },
  readAt: { type: String, required: false }, // presence = read
  snoozedUntil: { type: String, required: false },
  createdAt: { type: String, required: true },
});

notificationSchema.index({ workspaceId: 1, userId: 1, createdAt: -1 }); // inbox is newest-first

export const NotificationModel = model("Notification", notificationSchema, "notifications");
