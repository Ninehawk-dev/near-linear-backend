import { Schema } from "mongoose";

/**
 * Subdocument shapes reused by more than one wire model. Each is `_id: false` because its own
 * `id` field (not Mongo's `_id`) is the identity the contract defines — these are array elements,
 * not standalone documents.
 */

/** frontend/src/lib/data/types.ts:ResourceLink — used by Team.resources and Project.resources. */
export const resourceLinkSchema = new Schema(
  {
    id: { type: String, required: true },
    title: { type: String, required: true },
    url: { type: String, required: true },
  },
  { _id: false },
);

/** frontend/src/lib/data/types.ts:ReactionData — Issue.reactions. Empty buckets are dropped on write, not stored. */
export const reactionSchema = new Schema(
  {
    emoji: { type: String, required: true },
    userIds: { type: [String], required: true },
  },
  { _id: false },
);

/** frontend/src/lib/data/types.ts:AttachmentData — Issue.attachments. No blob storage; dataUrl is an inline base64 preview under ATTACHMENT_INLINE_MAX_BYTES. */
export const attachmentSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    size: { type: Number, required: true },
    type: { type: String, required: true },
    dataUrl: { type: String, required: false },
  },
  { _id: false },
);
