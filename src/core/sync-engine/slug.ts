/**
 * Ported from frontend/src/server/mcp/tools.ts's `create_project` tool (§11.5) and
 * frontend/src/components/projects/NewProjectDialog.tsx — the `name-slug-<12hex>` shape the app's
 * routes expect (`/{workspace}/project/{slug}/overview`). Reused by Phase 9's Project/Initiative
 * create hooks for the same reason the MCP tool needed it: the client is allowed to omit `slug`
 * entirely and let the server mint one.
 */

/** "Driver App" -> "driver-app" (route-safe). Never empty. */
export function slugifyName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug === "" ? "item" : slug;
}

/** First 12 hex characters found in `id` (a UUID has plenty) — the captured `-0f150687c354` suffix. */
function shortIdOf(id: string): string {
  const hex = id.replace(/[^0-9a-f]/gi, "").toLowerCase();
  return (hex + "0123456789ab").slice(0, 12);
}

export function deriveSlug(name: string, id: string): string {
  return `${slugifyName(name)}-${shortIdOf(id)}`;
}
