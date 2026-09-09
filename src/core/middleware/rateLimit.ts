import rateLimit, { type Options } from "express-rate-limit";

/**
 * Factory for scoped rate limiters. Not wired to any route yet — Phase 3b applies this to
 * /auth/*, Phase 12 to the integrations webhook (docs/IMPLEMENTATION_PLAN.md Phase 14).
 */
export function createRateLimiter(overrides: Partial<Options> = {}) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: true,
    legacyHeaders: false,
    ...overrides,
  });
}
