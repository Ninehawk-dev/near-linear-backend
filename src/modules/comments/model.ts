import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/** frontend/BACKEND_API.md §4.10 — CommentData. Threading is resolved client-side; the server returns a flat oldest-first list. */
const commentSchema = wireSchema({
  issueId: { type: String, required: true },
  authorId: { type: String, required: true },
  body: { type: String, required: true },
  parentId: { type: String, required: false },
  createdAt: { type: String, required: true },
  updatedAt: { type: String, required: true },
});

commentSchema.index({ workspaceId: 1, issueId: 1, createdAt: 1 });

export const CommentModel = model("Comment", commentSchema, "comments");
