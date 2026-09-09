/**
 * Ported from frontend/src/lib/workspace/teams.ts — the same default-team-key derivation and
 * six-state seed a fresh workspace's first team gets client-side today (docs/IMPLEMENTATION_PLAN.md
 * Phase 7, task 2: "port the logic from workspaces.ts server side"). Kept byte-identical so a
 * server-created workspace looks exactly like the client-only one it replaces.
 */

export const TEAM_KEY_MIN = 2;
export const TEAM_KEY_MAX = 5;

/** "Acme" and "Acme Labs" both land on "ACM" — the prefix a first issue should show. */
export function deriveWorkspaceTeamKey(name: string): string {
  const letters = name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^[^A-Z]+/, "");
  const candidate = letters.slice(0, 3);
  if (candidate.length >= TEAM_KEY_MIN) return candidate;
  return deriveTeamKeyFallback(name);
}

/** Multi-word names use initials ("Growth Team" -> "GT"); a single word takes its first three letters. */
function deriveTeamKeyFallback(name: string): string {
  const words = name
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((w) => w.length > 0);
  if (words.length === 0) return "TEAM";
  const raw = words.length > 1 ? words.map((w) => w[0]).join("") : words[0]!.slice(0, 3);
  const candidate = raw.replace(/^[^A-Z]+/, "").slice(0, TEAM_KEY_MAX);
  return candidate.length >= TEAM_KEY_MIN ? candidate : "TEAM";
}

export interface DefaultStateSeed {
  slug: string;
  name: string;
  color: string;
  category: "backlog" | "unstarted" | "started" | "completed" | "canceled";
  position: number;
}

/** frontend/src/lib/workspace/teams.ts:DEFAULT_TEAM_STATES — the same set src/lib/data/fixtures.ts seeds. */
export const DEFAULT_TEAM_STATES: DefaultStateSeed[] = [
  { slug: "backlog", name: "Backlog", color: "#bec2c8", category: "backlog", position: 0 },
  { slug: "todo", name: "Todo", color: "#e2e2e2", category: "unstarted", position: 0 },
  { slug: "in-progress", name: "In Progress", color: "#f2994a", category: "started", position: 0 },
  { slug: "done", name: "Done", color: "#5e6ad2", category: "completed", position: 0 },
  { slug: "canceled", name: "Canceled", color: "#8a8f98", category: "canceled", position: 0 },
  { slug: "duplicate", name: "Duplicate", color: "#8a8f98", category: "canceled", position: 1 },
];

export const DEFAULT_TEAM_ICON = "Team";
export const DEFAULT_TEAM_COLOR = "#5e6ad2";
