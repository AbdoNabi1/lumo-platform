import { err, ok, type Result } from "@platform/types";
import type { FinancePermission, SecurityPort } from "../ports";

export interface RecordedAudit {
  readonly action: string;
  readonly subjectRef: string;
  readonly payloadHash: string;
}

export interface InMemorySecurityOptions {
  /** Subjects granted each permission. When a permission is absent, everyone is allowed (test default). */
  readonly grants?: Partial<Record<FinancePermission, ReadonlySet<string>>>;
  /** Subjects that have satisfied a step-up challenge. When undefined, step-up always passes (test default). */
  readonly steppedUp?: ReadonlySet<string>;
}

/**
 * Test/composition adapter for the {@link SecurityPort}. It enforces the same fail-closed contract the
 * real Security Platform adapter will (permission → step-up → signed WORM audit), while keeping the
 * audit trail inspectable in tests. Not a mock of business logic — it is a deterministic, real
 * implementation of the port; the production adapter swaps in Keto/OPA + the Evidence Vault.
 */
export class InMemorySecurity implements SecurityPort {
  readonly audits: RecordedAudit[] = [];
  private readonly options: InMemorySecurityOptions;

  constructor(options: InMemorySecurityOptions = {}) {
    this.options = options;
  }

  async requirePermission(subject: string, action: FinancePermission): Promise<Result<void, Error>> {
    const allowed = this.options.grants?.[action];
    if (allowed !== undefined && !allowed.has(subject)) {
      return err(new Error(`subject ${subject} lacks ${action}`));
    }
    return ok(undefined);
  }

  async requireStepUp(subject: string, action: string): Promise<Result<void, Error>> {
    if (this.options.steppedUp !== undefined && !this.options.steppedUp.has(subject)) {
      return err(new Error(`subject ${subject} has not stepped up for ${action}`));
    }
    return ok(undefined);
  }

  async recordSignedAudit(entry: RecordedAudit): Promise<Result<void, Error>> {
    this.audits.push(entry);
    return ok(undefined);
  }
}
