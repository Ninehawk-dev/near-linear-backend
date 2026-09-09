import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { isAppError } from "../errors";
import { fail } from "../response";
import { logger } from "../logger";

/**
 * Central error handler for REST-style routes only (see core/errors.ts). Must be registered
 * last, after every router, per Express convention (4-arg signature is what makes Express treat
 * it as an error handler).
 */
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction,
): void {
  if (isAppError(err)) {
    if (err.status >= 500) {
      logger.error({ err, requestId: req.id }, "Request failed with server error");
    }
    fail(res, err.status, err.code, err.message, err.details);
    return;
  }

  if (err instanceof ZodError) {
    fail(res, 400, "invalid_request", "Request failed validation", err.issues);
    return;
  }

  // express.json() (body-parser) throws a SyntaxError with `.status`/`.statusCode` already set to
  // 400 on a malformed JSON body — without this, it would fall through to a bare 500 below, which
  // is exactly the footgun frontend/BACKEND_API.md §3.2 warns about on the mutation route (a
  // non-2xx here makes the client retry-loop the batch forever; a malformed body is genuinely the
  // client's fault and not worth retrying, but it must still be a clean 400, not a 500).
  const status = (err as { status?: unknown; statusCode?: unknown } | null)?.status ??
    (err as { statusCode?: unknown } | null)?.statusCode;
  if (typeof status === "number" && status >= 400 && status < 500) {
    fail(res, status, "bad_request", "Malformed request body");
    return;
  }

  logger.error({ err, requestId: req.id }, "Unhandled error");
  fail(res, 500, "internal_error", "Something went wrong");
}

export function notFoundHandler(req: Request, res: Response): void {
  fail(res, 404, "not_found", `No route for ${req.method} ${req.originalUrl}`);
}
