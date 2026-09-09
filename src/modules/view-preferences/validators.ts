import { z } from "zod";

/** Full-row (create) shape — frontend/BACKEND_API.md §4.14. */
export const viewPreferenceRowSchema = z.object({
  id: z.string(),
  userId: z.string(),
  viewKey: z.string(),
  layout: z.enum(["list", "board"]),
  grouping: z.string(),
  subGrouping: z.string(),
  ordering: z.string(),
  showSubIssues: z.boolean(),
  showEmptyGroups: z.boolean(),
  completedFilter: z.string(),
  displayProperties: z.array(z.string()),
  hiddenColumnIds: z.array(z.string()).optional(),
  nestedSubIssues: z.boolean().optional(),
  showSnoozed: z.boolean().optional(),
  showRead: z.boolean().optional(),
});

/** Full-row (create) shape — frontend/BACKEND_API.md §4.15. Every field but `newsletterOptIn` is required. */
export const userSettingsRowSchema = z.object({
  id: z.string(),
  homeView: z.string(),
  theme: z.enum(["system", "light", "dark"]),
  firstDayOfWeek: z.enum(["Monday", "Sunday"]),
  displayFullNames: z.boolean(),
  convertEmoticons: z.boolean(),
  commentSubmitKey: z.enum(["Enter", "ModEnter"]),
  fontSize: z.enum(["small", "default", "large"]),
  pointerCursor: z.boolean(),
  underlineLinks: z.boolean(),
  disableAnimations: z.boolean(),
  openInDesktop: z.boolean(),
  autoAssignSelf: z.boolean(),
  assignOnStart: z.boolean(),
  newsletterOptIn: z.boolean().optional(),
});
