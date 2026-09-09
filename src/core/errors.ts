/**
 * Error hierarchy for REST-style routes (auth, admin, etc.) where normal HTTP status semantics
 * apply. The sync-engine routes (Phase 6 — /api/sync/*) do NOT use these for per-transaction
 * problems: the contract requires 200 + a `rejected` map there, never a 4xx/5xx
 * (docs/IMPLEMENTATION_PLAN.md §5 Phase 6, frontend/BACKEND_API.md §3.2). Reserve AppError for
 * genuine transport-level failures.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class BadRequestError extends AppError {
  constructor(message = "Bad request", details?: unknown) {
    super(400, "bad_request", message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Unauthorized", code = "unauthorized") {
    super(401, code, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Forbidden") {
    super(403, "forbidden", message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Not found") {
    super(404, "not_found", message);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Conflict") {
    super(409, "conflict", message);
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}
