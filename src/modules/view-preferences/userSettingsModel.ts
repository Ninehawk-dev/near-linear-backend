import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/** frontend/BACKEND_API.md §4.15 — UserSettingsData. `_id` equals the `userId`; every field except `newsletterOptIn` is required — send a complete row. */
const userSettingsSchema = wireSchema({
  homeView: { type: String, required: true },
  theme: { type: String, enum: ["system", "light", "dark"], required: true },
  firstDayOfWeek: { type: String, enum: ["Monday", "Sunday"], required: true },
  displayFullNames: { type: Boolean, required: true },
  convertEmoticons: { type: Boolean, required: true },
  commentSubmitKey: { type: String, enum: ["Enter", "ModEnter"], required: true },
  fontSize: { type: String, enum: ["small", "default", "large"], required: true },
  pointerCursor: { type: Boolean, required: true },
  underlineLinks: { type: Boolean, required: true },
  disableAnimations: { type: Boolean, required: true },
  openInDesktop: { type: Boolean, required: true },
  autoAssignSelf: { type: Boolean, required: true },
  assignOnStart: { type: Boolean, required: true },
  newsletterOptIn: { type: Boolean, required: false }, // SCHEMA_VERSION 7; absent = not opted in
});

export const UserSettingsModel = model("UserSettings", userSettingsSchema, "user_settings");
