import express, { Router } from "express";
import { authorize } from "../../core/authz";
import { createRateLimiter } from "../../core/middleware/rateLimit";
import { requireAuth } from "../auth";
import {
  deleteConnection,
  deleteRule,
  getConnections,
  getRules,
  postConnection,
  postRule,
} from "./adminController";
import { postInboundWebhook } from "./controller";

/**
 * Mounted at `/api/integrations` in app.ts, BEFORE the app's global `express.json()` — see
 * controller.ts's doc comment for why this route owns its own raw-body parsing.
 */
export const integrationsWebhookRouter = Router();

// Phase 14, task 1. Signature verification (when INTEGRATIONS_SIGNING_SECRET is set) is the real
// defense against a forged payload; this bounds request VOLUME regardless of authenticity — a
// wrong-signature flood, or a misbehaving/compromised provider connection, still costs a hash
// comparison and a DB round trip per request. 300/min per IP comfortably covers a legitimate
// provider's real traffic (Slack/Teams deliver one request per message, not per recipient) while
// bounding abuse.
const webhookRateLimit = createRateLimiter({ windowMs: 60 * 1000, limit: 300 });

integrationsWebhookRouter.post(
  "/inbound",
  webhookRateLimit,
  express.text({ type: () => true }),
  (req, res, next) => {
    postInboundWebhook(req, res).catch(next);
  },
);

/** Mounted at `/admin/integrations` in app.ts, alongside every other `/admin/*` route. */
export const integrationsAdminRouter = Router();
integrationsAdminRouter.use(requireAuth);

integrationsAdminRouter.get("/connections", authorize("admin:integrations:manage"), getConnections);
integrationsAdminRouter.post("/connections", authorize("admin:integrations:manage"), postConnection);
integrationsAdminRouter.delete("/connections/:id", authorize("admin:integrations:manage"), deleteConnection);
integrationsAdminRouter.get(
  "/connections/:id/rules",
  authorize("admin:integrations:manage"),
  getRules,
);
integrationsAdminRouter.post(
  "/connections/:id/rules",
  authorize("admin:integrations:manage"),
  postRule,
);
integrationsAdminRouter.delete(
  "/connections/:id/rules/:ruleId",
  authorize("admin:integrations:manage"),
  deleteRule,
);
