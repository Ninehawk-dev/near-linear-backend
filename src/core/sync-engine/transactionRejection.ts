/**
 * Bakes in frontend/BACKEND_API.md §3.2's "most important status-code rule" so it's structurally
 * hard to violate once Phase 6 builds the real mutation route: a problem with ONE transaction in
 * a batch (unknown model, missing row, denied by RBAC/ABAC, a business-rule rejection) must never
 * throw or produce a non-2xx — the client treats any non-2xx as retryable and will resubmit the
 * whole batch forever (§3.2's warning). It must become an entry in `MutationResponse.rejected`
 * instead, with the batch's HTTP response staying 200.
 *
 * Throw `TransactionRejected` from inside per-transaction logic (a hook, an authz check, a
 * not-found lookup) to mean "reject this one transaction with this message." Any *other* thrown
 * error is still caught and turned into a generic rejection — not re-thrown — because even an
 * unexpected bug in per-transaction logic must not turn into an HTTP 5xx on this route; it should
 * surface as a rejection the client can see and stop retrying, and get logged loudly on the server
 * side instead.
 */
export class TransactionRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TransactionRejected";
  }
}

export type TransactionOutcome<T> = { ok: true; value: T } | { ok: false; message: string };

export async function runTransactionSafely<T>(
  fn: () => Promise<T>,
  onUnexpectedError?: (err: unknown) => void,
): Promise<TransactionOutcome<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (err) {
    if (err instanceof TransactionRejected) {
      return { ok: false, message: err.message };
    }
    onUnexpectedError?.(err);
    return { ok: false, message: "Internal error processing transaction" };
  }
}
