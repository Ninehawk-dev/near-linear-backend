import type { Request, Response } from "express";
import { processInboundMessage } from "./pipeline";
import { signatureFailure } from "./signature";
import { inboundSchema } from "./validators";

/**
 * `POST /api/integrations/inbound` (docs/IMPLEMENTATION_PLAN.md Phase 12, task 2). Mounted in
 * app.ts with its own `express.text()` body parser, BEFORE the app's global `express.json()` —
 * the response shapes here (`{accepted, error}`, not this project's usual `{ok, data}`/`{ok,
 * error}` envelope) are dictated verbatim by frontend/BACKEND_API.md §7.2, including for a
 * malformed-JSON body, so this route must own its own parsing rather than fall through to the
 * generic error handler's shape.
 */
export async function postInboundWebhook(req: Request, res: Response): Promise<void> {
  const rawBody = typeof req.body === "string" ? req.body : "";

  const signatureError = signatureFailure(req, rawBody);
  if (signatureError !== undefined) {
    res.status(401).json({ accepted: false, error: signatureError });
    return;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(rawBody);
  } catch {
    res.status(400).json({ accepted: false, error: "Invalid JSON body" });
    return;
  }

  const parsed = inboundSchema.safeParse(raw);
  if (!parsed.success) {
    res.status(400).json({
      accepted: false,
      error: "Invalid inbound message",
      details: parsed.error.issues,
    });
    return;
  }

  const result = await processInboundMessage(parsed.data);
  res.status(202).json(result);
}
