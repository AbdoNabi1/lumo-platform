import type { PlatformKpis } from "./platform-kpis";

/** A projected fact — a canonical integration event type + its (loose) payload. */
export interface ProjectedEvent {
  readonly type: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * Projects integration events onto the {@link PlatformKpis} read model. Read-only mapping — it derives KPIs from
 * events other contexts already publish (Tenancy/Licensing/Usage/System). Owns no business logic. Numeric hints
 * (mrr/amount) are read from the payload when present; the events themselves stay PII-free + minimal (ADR-0006).
 */
export class PlatformConsoleProjection {
  constructor(private readonly kpis: PlatformKpis) {}

  project(event: ProjectedEvent): void {
    switch (event.type) {
      case "tenancy.tenant.created": return this.kpis.onTenantRegistered();
      case "tenancy.tenant.suspended": return this.kpis.onTenantSuspended();
      case "tenancy.tenant.activated": return this.kpis.onTenantReactivated();
      case "licensing.subscription.started": return str(event.payload.status) === "trial" ? this.kpis.onTrialStarted() : this.kpis.onSubscriptionActivated(num(event.payload.mrrMinor));
      case "licensing.subscription.activated": return this.kpis.onSubscriptionActivated(num(event.payload.mrrMinor));
      case "licensing.subscription.cancelled": return this.kpis.onSubscriptionCancelled(num(event.payload.mrrMinor));
      case "licensing.invoice.paid": return this.kpis.onInvoicePaid(num(event.payload.amountMinor));
      case "platform.usage.recorded": return this.kpis.onUsage(str(event.payload.resource), num(event.payload.amount));
      case "payments.intent.failed": return this.kpis.onPaymentFailed();
      case "system.job.failed": return this.kpis.onJobFailed();
      default: return undefined;
    }
  }
}
