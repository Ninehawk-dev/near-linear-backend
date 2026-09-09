import { describe, expect, it, vi } from "vitest";
import { TransactionRejected, runTransactionSafely } from "../src/core/sync-engine/transactionRejection";

describe("runTransactionSafely", () => {
  it("returns ok:true with the value on success", async () => {
    const result = await runTransactionSafely(async () => 42);
    expect(result).toEqual({ ok: true, value: 42 });
  });

  it("turns a thrown TransactionRejected into ok:false with its message, not a throw", async () => {
    const result = await runTransactionSafely(async () => {
      throw new TransactionRejected('Unknown Issue id "issue-x" for update');
    });
    expect(result).toEqual({ ok: false, message: 'Unknown Issue id "issue-x" for update' });
  });

  it("swallows an unexpected error into a generic rejection instead of rethrowing", async () => {
    const onUnexpectedError = vi.fn();
    const boom = new Error("unexpected bug");

    const result = await runTransactionSafely(async () => {
      throw boom;
    }, onUnexpectedError);

    expect(result).toEqual({ ok: false, message: "Internal error processing transaction" });
    expect(onUnexpectedError).toHaveBeenCalledWith(boom);
  });

  it("never rejects the returned promise, even on an unexpected error", async () => {
    await expect(
      runTransactionSafely(async () => {
        throw new Error("should never escape as a rejected promise");
      }),
    ).resolves.toMatchObject({ ok: false });
  });
});
