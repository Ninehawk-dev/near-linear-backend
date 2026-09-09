import express, { Router } from "express";
import { deleteMcp, getMcp, postMcp } from "./controller";

/**
 * Mounted at `/api/mcp` in app.ts, BEFORE the app's global `express.json()` — same reasoning as
 * the integrations webhook (modules/integrations/routes.ts): the JSON-RPC error envelope is
 * dictated verbatim by frontend/BACKEND_API.md §11.7, including for a malformed-JSON body, so this
 * route owns its own raw-body parsing rather than falling through to the generic error handler.
 */
export const mcpRouter = Router();

mcpRouter.post("/", express.text({ type: () => true }), (req, res, next) => {
  postMcp(req, res).catch(next);
});
mcpRouter.get("/", getMcp);
mcpRouter.delete("/", deleteMcp);
