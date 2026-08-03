import { err, ok, type Result } from "@platform/types";
import { isDomainError, UnexpectedError, type DomainError } from "@platform/utils";

/**
 * Runs a domain factory that signals invariant violations by throwing a `DomainError` (e.g.
 * `Journal.post`, `ExchangeRate.create`) and lifts the result into the `Result` channel the
 * application layer speaks. A non-domain throw is wrapped as `UnexpectedError` (a real bug, surfaced
 * by middleware) rather than swallowed.
 */
export function attempt<T>(fn: () => T): Result<T, DomainError> {
  try {
    return ok(fn());
  } catch (error) {
    if (isDomainError(error)) return err(error);
    return err(new UnexpectedError("Unexpected error in domain factory", { cause: error }));
  }
}
