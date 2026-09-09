import { TeamModel } from "../../modules/teams";
import { WorkspaceCounterModel } from "./models";

/**
 * docs/IMPLEMENTATION_PLAN.md Phase 6, task 2. Atomic `$inc` only — no other code anywhere reads
 * this value then writes it back, which is exactly the race the plan's Phase 1/2 audit flagged as
 * a real risk once Express's async I/O interleaves concurrent requests (unlike the reference
 * mock's single-threaded synchronous JS).
 */
export async function nextWorkspaceSyncId(workspaceId: string): Promise<number> {
  const doc = await WorkspaceCounterModel.findOneAndUpdate(
    { _id: workspaceId },
    { $inc: { lastSyncId: 1 } },
    { upsert: true, new: true },
  );
  return doc.lastSyncId;
}

/**
 * Allocates the next issue number for a team and bumps `Team.issueCounter` in the same atomic
 * operation. Not wired into any hook yet — Phase 8's Issue `beforeApply` hook is the first real
 * caller; built now because Phase 6 owns every counter primitive (§1's "Counter allocation"
 * decision).
 *
 * `{ new: false }` (the default) returns the document *before* the increment — `issueCounter`'s
 * pre-increment value is documented as "next issue number" (frontend/BACKEND_API.md §4.3), i.e.
 * exactly the number to assign to the row being created right now.
 */
export async function nextIssueNumber(workspaceId: string, teamId: string): Promise<number> {
  const doc = await TeamModel.findOneAndUpdate(
    { workspaceId, id: teamId },
    { $inc: { issueCounter: 1 } },
  ).lean<{ issueCounter: number } | null>();
  if (!doc) {
    throw new Error(`Cannot allocate an issue number: team "${teamId}" not found in workspace "${workspaceId}"`);
  }
  return doc.issueCounter;
}
