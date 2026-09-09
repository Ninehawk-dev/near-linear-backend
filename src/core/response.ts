import type { Response } from "express";

/**
 * Response envelope conventions for REST-style routes. The sync-engine routes (Phase 6) have
 * their own wire shapes dictated by the contract (BootstrapPayload, MutationResponse, SSE frames)
 * and do not use these helpers.
 */
export function ok<T>(res: Response, data: T, status = 200): Response {
  return res.status(status).json({ ok: true, data });
}

export function fail(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: unknown,
): Response {
  return res.status(status).json({ ok: false, error: { code, message, details } });
}
