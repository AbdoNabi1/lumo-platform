import { err, ok, type Result } from "@platform/types";
import { BusinessRuleError, type DomainError } from "@platform/utils";
import type { FinancePermission, SecurityPort } from "../ports";

export interface AuthorizeOptions {
  /** Sensitive financial actions require a step-up (re-auth) challenge (design §10). */
  readonly stepUp?: boolean;
}

/**
 * Enforces the Security Platform in front of a financial action — **no command bypasses it** (Zero
 * Trust, least privilege). Checks the permission, then (for sensitive actions) a step-up challenge.
 * Failures from the port are surfaced as `DomainError`s so the use case fails closed.
 */
export async function authorize(
  security: SecurityPort,
  subject: string,
  action: string,
  permission: FinancePermission,
  options: AuthorizeOptions = {},
): Promise<Result<void, DomainError>> {
  const permitted = await security.requirePermission(subject, permission);
  if (!permitted.ok) {
    return err(new BusinessRuleError(`Permission denied for ${action}: ${permitted.error.message}`));
  }
  if (options.stepUp) {
    const steppedUp = await security.requireStepUp(subject, action);
    if (!steppedUp.ok) {
      return err(new BusinessRuleError(`Step-up required for ${action}: ${steppedUp.error.message}`));
    }
  }
  return ok(undefined);
}

/**
 * Writes an immutable, digitally-signed audit record (WORM / Evidence Vault) for a completed financial
 * mutation. Called inside the unit of work so the audit commits atomically with the state + outbox.
 */
export async function auditSigned(
  security: SecurityPort,
  action: string,
  subjectRef: string,
  payload: unknown,
): Promise<Result<void, DomainError>> {
  const recorded = await security.recordSignedAudit({
    action,
    subjectRef,
    payloadHash: stableHash(payload),
  });
  if (!recorded.ok) {
    return err(new BusinessRuleError(`Audit failed for ${action}: ${recorded.error.message}`));
  }
  return ok(undefined);
}

/**
 * Deterministic FNV-1a hash of a payload's canonical JSON — a dependency-free content fingerprint for
 * the audit record (the real Security adapter re-hashes + signs; this is a stable, reproducible id).
 */
export function stableHash(payload: unknown): string {
  const json = JSON.stringify(payload) ?? "null";
  let hash = 0x811c9dc5;
  for (let i = 0; i < json.length; i += 1) {
    hash ^= json.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
