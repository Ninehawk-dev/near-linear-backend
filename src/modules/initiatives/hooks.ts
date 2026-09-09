import { deriveSlug } from "../../core/sync-engine/slug";
import type { HookContext } from "../../core/sync-engine/registry";

/** docs/IMPLEMENTATION_PLAN.md Phase 9, task 2: generate a slug on create if the client omitted one. */
export function initiativeBeforeApply(ctx: HookContext): void {
  if (ctx.kind !== "create") return;
  if (typeof ctx.data.slug === "string" && ctx.data.slug.trim() !== "") return;
  const name = typeof ctx.data.name === "string" ? ctx.data.name : "";
  ctx.data.slug = deriveSlug(name, ctx.modelId);
}
