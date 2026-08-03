import type { Clock } from "@platform/contracts";
import type { Database } from "@platform/db";
import { DEFAULT_WARNING_THRESHOLD, type QuotaRequest, type QuotaState, type QuotaVerdict, type UsageQuotaPort } from "@platform/entitlement";

/**
 * Production `UsageQuotaPort` (P1.3 §4) — a **read** over Licensing's event-sourced `UsageCounter` projection
 * (per tenant × resource × period). Consumption stays owned by Usage/Licensing (via `platform.usage.recorded`);
 * this adapter only reads the current counter and derives a quota verdict. Deterministic and side-effect-free.
 */
export class PrismaUsageQuota implements UsageQuotaPort {
  constructor(private readonly deps: { readonly prisma: Database; readonly clock: Clock; readonly warnAt?: number }) {}

  private period(): string {
    return this.deps.clock.now().toISOString().slice(0, 7); // YYYY-MM (matches Licensing's UsageCounter period)
  }

  async check(request: QuotaRequest): Promise<QuotaVerdict> {
    const row = await this.deps.prisma.usageCounter.findFirst({ where: { resource: request.resource, period: this.period(), tenantRef: request.tenant } });
    const used = (row?.current ?? 0) + (request.amount ?? 1);
    const limit = row?.limit ?? -1;
    if (limit < 0) return { resource: request.resource, state: "ok", used, limit: -1, ratio: 0 };
    const ratio = limit === 0 ? 1 : used / limit;
    let state: QuotaState = "ok";
    if (used > limit) state = "hard_exceeded";
    else if (ratio >= (this.deps.warnAt ?? DEFAULT_WARNING_THRESHOLD)) state = "warning";
    return { resource: request.resource, state, used, limit, ratio };
  }
}
