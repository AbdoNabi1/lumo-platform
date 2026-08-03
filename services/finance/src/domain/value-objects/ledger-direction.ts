/**
 * The two sides of a double-entry posting. Every ledger amount is a **positive** {@link Money}
 * magnitude carrying a direction — the sign of a balance is derived from the account's normal side,
 * never stored as a negative amount (the shared-kernel `Money` is non-negative by design).
 */
export type LedgerDirection = "debit" | "credit";

/** The opposite direction — used to build reversing entries. */
export function oppositeDirection(direction: LedgerDirection): LedgerDirection {
  return direction === "debit" ? "credit" : "debit";
}
