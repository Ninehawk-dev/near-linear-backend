/**
 * Ported from frontend/src/lib/data/fixtures.ts (the 80-row DEMO dataset referenced throughout
 * frontend/BACKEND_API.md's worked examples). Values are transcribed verbatim — same ids, same
 * timestamps, same content — so this backend's seeded workspace matches what the contract's own
 * examples show. Not the wire types (this project doesn't depend on the frontend package); shapes
 * are plain object literals validated instead by the round-trip test in
 * backend/test/schemas.roundtrip.test.ts and by Mongoose's own schema validation on insert.
 */

import type { ModelName } from "../core/sync-engine/wireTypes";

export type { ModelName };

export interface FixtureRow {
  model: ModelName;
  data: Record<string, unknown> & { id: string };
}

function row(model: ModelName, data: Record<string, unknown> & { id: string }): FixtureRow {
  return { model, data };
}

// ---------- demo workspace / team / user constants ----------

export const DEMO_WORKSPACE = {
  id: "ws-synquic",
  slug: "synquic-labs",
  name: "Synquic",
};

const TEAMS = [
  { id: "t-trendzo", key: "TRENDZO", name: "Trendzo", icon: "Team", color: "#00a0ff" },
  { id: "t-pgme", key: "PGME", name: "PGME", icon: "Feather", color: "#008fff" },
  { id: "t-shrujan", key: "SHR", name: "Shrujan", icon: "Team", color: "#00aa00" },
  { id: "t-icon", key: "ICO", name: "Icon", icon: "Chip", color: "#f85911" },
  { id: "t-trikaal", key: "TRI", name: "Trikaal", icon: "Europe", color: "#789c00" },
  { id: "t-tiffsy", key: "TIF", name: "Tiffsy", icon: "Radar", color: "#d67600" },
  { id: "t-homingo", key: "HOM", name: "Homingo", icon: "Home", color: "#00b187" },
];

const USERS = [
  { id: "u-yk", name: "yatharth.kaushal@synquic.in", initials: "YK", avatarColor: "lch(70% 60 210)" },
  { id: "u-cd", name: "chandresh.delwar@synquic.in", initials: "CD", avatarColor: "lch(60% 60 140)" },
];

// ---------- fixed clock (deterministic, matches frontend capture timestamps) ----------

const T_ISSUE_CREATED = "2026-08-24T17:35:28.000Z";
const T_ISSUE_STATE_CHANGED = "2026-08-24T17:50:00.000Z";
const T_ISSUE_ENRICHED = "2026-08-24T18:10:00.000Z";
const T_NOTIFICATION = "2026-08-24T16:20:00.000Z";
const T_PROJECT_CREATED = "2026-08-24T15:57:57.000Z";
const T_PROJECT_UPDATED = "2026-08-24T17:25:02.000Z";
const T_WORKSPACE_CREATED = "2026-07-01T09:00:00.000Z";

const WORKSPACE_ID = DEMO_WORKSPACE.id;
const USER_YK = "u-yk";
const USER_CD = "u-cd";

// ---------- workspace + users ----------

const workspace = {
  id: WORKSPACE_ID,
  slug: DEMO_WORKSPACE.slug,
  name: DEMO_WORKSPACE.name,
  createdAt: T_WORKSPACE_CREATED,
};

const users = USERS.map((u, i) => ({
  id: u.id,
  email: u.name,
  name: u.name,
  displayName: u.name.split("@")[0] ?? u.name,
  initials: u.initials,
  avatarColor: u.avatarColor,
  role: i === 0 ? "admin" : "member",
  joinedAt: T_WORKSPACE_CREATED,
}));

const userSettings = {
  id: USER_YK,
  homeView: "agent",
  theme: "dark",
  firstDayOfWeek: "Monday",
  displayFullNames: true,
  convertEmoticons: true,
  commentSubmitKey: "Enter",
  fontSize: "default",
  pointerCursor: false,
  underlineLinks: false,
  disableAnimations: false,
  openInDesktop: false,
  autoAssignSelf: false,
  assignOnStart: false,
};

// ---------- teams ----------

const teams = TEAMS.map((t, i) => ({
  id: t.id,
  key: t.key,
  name: t.name,
  icon: t.icon,
  color: t.color,
  sortOrder: i,
  cyclesEnabled: t.key === "TRENDZO",
  triageEnabled: t.key === "TRENDZO",
  issueCounter: t.key === "TRENDZO" ? 40 : 1,
  memberIds: [USER_YK, USER_CD],
}));

// ---------- workflow states (identical set per team) ----------

const STATE_SEEDS = [
  { slug: "backlog", name: "Backlog", color: "#bec2c8", category: "backlog", position: 0 },
  { slug: "todo", name: "Todo", color: "#e2e2e2", category: "unstarted", position: 0 },
  { slug: "in-progress", name: "In Progress", color: "#f2994a", category: "started", position: 0 },
  { slug: "done", name: "Done", color: "#5e6ad2", category: "completed", position: 0 },
  { slug: "canceled", name: "Canceled", color: "#8a8f98", category: "canceled", position: 0 },
  { slug: "duplicate", name: "Duplicate", color: "#8a8f98", category: "canceled", position: 1 },
];

function stateId(teamKey: string, slug: string): string {
  return `state-${teamKey.toLowerCase()}-${slug}`;
}

const workflowStates = [
  ...TEAMS.flatMap((team) =>
    STATE_SEEDS.map((s) => ({
      id: stateId(team.key, s.slug),
      teamId: team.id,
      name: s.name,
      color: s.color,
      category: s.category,
      position: s.position,
    })),
  ),
  {
    id: stateId("TRENDZO", "triage"),
    teamId: "t-trendzo",
    name: "Triage",
    color: "#f2994a",
    category: "triage",
    position: 0,
  },
];

// ---------- labels (workspace scope) ----------

const labels = [
  { id: "label-bug", name: "Bug", color: "#eb5757", isGroup: false },
  { id: "label-feature", name: "Feature", color: "#bb87fc", isGroup: false },
  { id: "label-improvement", name: "Improvement", color: "#4ea7fc", isGroup: false },
];

// ---------- projects ----------

const projects = [
  {
    id: "proj-driver-app",
    slug: "driver-app-0f150687c354",
    name: "Driver App",
    icon: "🚚",
    color: "lch(74.025% 57.688 76.196)",
    summary: "Expo/React Native app for delivery agents — orders, door events, COD",
    description:
      "Delivery agent app. Receives orders, updates status, logs door events, captures photos, records COD collection — every action tied to an authenticated agent identity for the audit trail. Stack: Expo · React Native.\n\nRepo: https://github.com/Trendzo/driver-app\nLocal: c:\\AIB\\Products\\Trendzo\\driver-app",
    statusCategory: "started",
    health: "noUpdate",
    priority: 0,
    leadId: USER_YK,
    memberIds: [USER_YK],
    teamIds: ["t-trendzo"],
    startDate: "2026-07-27",
    targetDate: "2026-09-30",
    sortOrder: 100,
    createdAt: T_PROJECT_CREATED,
    updatedAt: T_PROJECT_UPDATED,
  },
  {
    id: "proj-consumer-app",
    slug: "consumer-app-497bbe64f8a3",
    name: "Consumer App",
    icon: "📱",
    color: "#4ea7fc",
    statusCategory: "started",
    health: "noUpdate",
    priority: 0,
    leadId: USER_YK,
    memberIds: [USER_YK],
    teamIds: ["t-trendzo"],
    targetDate: "2026-09-30",
    sortOrder: 200,
    createdAt: T_PROJECT_CREATED,
    updatedAt: T_PROJECT_CREATED,
  },
  {
    id: "proj-retailer-app",
    slug: "retailer-app-2393a08d4f2e",
    name: "Retailer App",
    icon: "🛍️",
    color: "#bb87fc",
    statusCategory: "planned",
    health: "noUpdate",
    priority: 0,
    leadId: USER_YK,
    memberIds: [USER_YK],
    teamIds: ["t-trendzo"],
    targetDate: "2026-08-21",
    sortOrder: 300,
    createdAt: T_PROJECT_CREATED,
    updatedAt: T_PROJECT_CREATED,
  },
  {
    id: "proj-web-portal",
    slug: "web-portal-902a67da7af5",
    name: "Web Portal",
    icon: "🖥️",
    color: "#0f7488",
    statusCategory: "planned",
    health: "noUpdate",
    priority: 0,
    leadId: USER_YK,
    memberIds: [USER_YK],
    teamIds: ["t-trendzo"],
    targetDate: "2026-09-30",
    sortOrder: 400,
    createdAt: T_PROJECT_CREATED,
    updatedAt: T_PROJECT_CREATED,
  },
  {
    id: "proj-backend",
    slug: "backend-bec6d7f9d026",
    name: "Backend",
    icon: "⚙️",
    color: "#95a2b3",
    statusCategory: "planned",
    health: "noUpdate",
    priority: 0,
    leadId: USER_YK,
    memberIds: [USER_YK],
    teamIds: ["t-trendzo"],
    targetDate: "2026-09-30",
    sortOrder: 500,
    createdAt: T_PROJECT_CREATED,
    updatedAt: T_PROJECT_CREATED,
  },
  {
    id: "proj-acti-pro",
    slug: "acti-pro-a31e4c9efb8e",
    name: "Acti Pro",
    color: "lch(80% 90 85)",
    statusCategory: "started",
    health: "noUpdate",
    priority: 0,
    memberIds: [],
    teamIds: ["t-pgme"],
    sortOrder: 600,
    createdAt: "2026-08-10T10:00:00.000Z",
    updatedAt: "2026-08-10T10:00:00.000Z",
  },
  {
    id: "proj-icon-realty",
    slug: "icon-realty-52437cf88429",
    name: "Icon Realty",
    color: "#f2994a",
    statusCategory: "planned",
    health: "noUpdate",
    priority: 4,
    memberIds: [],
    teamIds: ["t-icon"],
    sortOrder: 700,
    createdAt: "2026-08-10T10:00:00.000Z",
    updatedAt: "2026-08-10T10:00:00.000Z",
  },
  {
    id: "proj-shrujan",
    slug: "shrujan-8b34fb90f02f",
    name: "Shrujan",
    color: "lch(48% 59.31 288.43)",
    statusCategory: "backlog",
    health: "noUpdate",
    priority: 0,
    memberIds: [],
    teamIds: ["t-shrujan"],
    sortOrder: 800,
    createdAt: "2026-08-10T10:00:00.000Z",
    updatedAt: "2026-08-10T10:00:00.000Z",
  },
  {
    id: "proj-trikaal",
    slug: "trikaal-bd0a60103061",
    name: "Trikaal",
    color: "#95a2b3",
    statusCategory: "backlog",
    health: "noUpdate",
    priority: 0,
    memberIds: [],
    teamIds: ["t-trikaal"],
    sortOrder: 900,
    createdAt: "2026-08-10T10:00:00.000Z",
    updatedAt: "2026-08-10T10:00:00.000Z",
  },
  {
    id: "proj-cleanse-ayurveda",
    slug: "cleanse-ayurveda-75329d72d82a",
    name: "Cleanse Ayurveda",
    color: "#26b5ce",
    statusCategory: "planned",
    health: "noUpdate",
    priority: 2,
    memberIds: [],
    teamIds: ["t-pgme"],
    targetDate: "2026-08-11",
    sortOrder: 1000,
    createdAt: "2026-08-10T10:00:00.000Z",
    updatedAt: "2026-08-10T10:00:00.000Z",
  },
];

// ---------- milestones ----------

const milestones = [
  {
    id: "ms-driver-m3",
    projectId: "proj-driver-app",
    name: "M3 · Delivery flow (handover → deliver → proof)",
    description:
      "Driver app wired to the new agent backend: login, see assigned deliveries, pickup at store (pickup-code), deliver, capture proof, record COD. (Door try-and-buy + returns are M4.)",
    targetDate: "2026-08-28",
    sortOrder: 100,
  },
  {
    id: "ms-consumer-m3",
    projectId: "proj-consumer-app",
    name: "M3 · Place & track orders (seeded)",
    targetDate: "2026-08-24",
    sortOrder: 100,
  },
  {
    id: "ms-retailer-m1",
    projectId: "proj-retailer-app",
    name: "M1 · AI listing live + catalogue mgmt + download",
    targetDate: "2026-07-22",
    sortOrder: 100,
  },
  {
    id: "ms-web-portal-m1",
    projectId: "proj-web-portal",
    name: "M1 · Admin can view stores & catalogues (real data)",
    targetDate: "2026-07-24",
    sortOrder: 100,
  },
  {
    id: "ms-backend-m1",
    projectId: "proj-backend",
    name: "M1 · Retailer AI-listing + catalogue APIs verified",
    targetDate: "2026-07-13",
    sortOrder: 100,
  },
];

// ---------- cycles (TRENDZO only) ----------

const cycles = [
  {
    id: "cycle-trendzo-1",
    teamId: "t-trendzo",
    number: 1,
    startsAt: "2026-08-10T00:00:00.000Z",
    endsAt: "2026-08-24T00:00:00.000Z",
  },
  {
    id: "cycle-trendzo-2",
    teamId: "t-trendzo",
    number: 2,
    startsAt: "2026-08-24T00:00:00.000Z",
    endsAt: "2026-09-07T00:00:00.000Z",
  },
];

// ---------- issue TRENDZO-37 ----------

const issueTre37 = {
  id: "issue-tre-37",
  identifier: "TRENDZO-37",
  number: 37,
  teamId: "t-trendzo",
  title: "Research Work",
  description:
    "- [ ] ai models/ deployment pipeline mock up gen and virtual try on cheaper way for this functionality\n" +
    "- [ ] billing software to be integrated with our register service - billing s/w with good customer support",
  stateId: stateId("TRENDZO", "in-progress"),
  priority: 2,
  creatorId: USER_YK,
  labelIds: ["label-feature", "label-improvement"],
  projectId: "proj-driver-app",
  milestoneId: "ms-driver-m3",
  dueDate: "2026-09-30",
  cycleId: "cycle-trendzo-2",
  subscriberIds: [USER_YK],
  sortOrder: 1000,
  createdAt: T_ISSUE_CREATED,
  updatedAt: T_ISSUE_ENRICHED,
};

// ---------- triage arrivals ----------

const T_TRIAGE_1 = "2026-08-24T18:05:00.000Z";
const T_TRIAGE_2 = "2026-08-24T18:40:00.000Z";

const triageIssues = [
  {
    id: "issue-tre-38",
    identifier: "TRENDZO-38",
    number: 38,
    teamId: "t-trendzo",
    title: "Payment declined for COD orders above ₹5,000",
    description:
      "Reported through the Slack #support channel: three retailers hit a " +
      "payment-declined screen while collecting cash-on-delivery above " +
      "₹5,000. Needs a repro against the staging payment service.",
    stateId: stateId("TRENDZO", "triage"),
    priority: 0,
    creatorId: USER_CD,
    labelIds: [],
    subscriberIds: [USER_CD],
    sortOrder: 1100,
    createdAt: T_TRIAGE_1,
    updatedAt: T_TRIAGE_1,
  },
  {
    id: "issue-tre-39",
    identifier: "TRENDZO-39",
    number: 39,
    teamId: "t-trendzo",
    title: "Crash opening retailer catalogue from a push notification",
    description:
      "Sentry TRENDZO-APP-4F2: NullPointerException in " +
      "CatalogueDeepLinkHandler when the app cold-starts from a catalogue " +
      "push. 11 events · 3 users affected.",
    stateId: stateId("TRENDZO", "triage"),
    priority: 0,
    creatorId: USER_CD,
    labelIds: [],
    subscriberIds: [USER_CD],
    sortOrder: 1200,
    createdAt: T_TRIAGE_2,
    updatedAt: T_TRIAGE_2,
  },
];

const activities = [
  {
    id: "act-tre-37-created",
    issueId: "issue-tre-37",
    actorId: USER_YK,
    type: "created",
    createdAt: T_ISSUE_CREATED,
  },
  {
    id: "act-tre-37-state",
    issueId: "issue-tre-37",
    actorId: USER_CD,
    type: "stateChanged",
    from: "Backlog",
    to: "In Progress",
    createdAt: T_ISSUE_STATE_CHANGED,
  },
];

// ---------- welcome notification ----------

const notifications = [
  {
    id: "notif-welcome",
    userId: USER_YK,
    type: "welcome",
    title: "Welcome to Linear-style workspace",
    snippet: "Watch an introductory video and access a list of resources below.",
    createdAt: T_NOTIFICATION,
  },
];

/**
 * Deterministic seed rows in referential order (parents before dependents). Every call returns a
 * fresh deep clone so callers may freely stamp/mutate (e.g. adding `workspaceId`) without
 * affecting later calls.
 */
export function buildFixtures(): FixtureRow[] {
  const rows: FixtureRow[] = [
    row("Workspace", workspace),
    ...users.map((u) => row("User", u)),
    row("UserSettings", userSettings),
    ...teams.map((t) => row("Team", t)),
    ...workflowStates.map((s) => row("WorkflowState", s)),
    ...labels.map((l) => row("Label", l)),
    ...projects.map((p) => row("Project", p)),
    ...milestones.map((m) => row("Milestone", m)),
    ...cycles.map((c) => row("Cycle", c)),
    row("Issue", issueTre37),
    ...triageIssues.map((i) => row("Issue", i)),
    ...activities.map((a) => row("Activity", a)),
    ...notifications.map((n) => row("Notification", n)),
  ];
  return structuredClone(rows);
}
