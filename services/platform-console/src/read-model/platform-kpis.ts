/**
 * The Platform Console KPI read model (ADR-0018 addendum-2 §J). A **read-model only** — it owns no business data
 * and no business logic; it projects platform-wide KPIs from integration events (tenancy/licensing/usage/system).
 * The foundation for Merchant 360 + the Operations Center (Sprint 5.7).
 */
export interface PlatformKpiSnapshot {
  // business
  readonly mrrMinor: number;
  readonly arrMinor: number;
  readonly revenueMinor: number;
  readonly newTenants: number;
  readonly activeTenants: number;
  readonly trialTenants: number;
  readonly churnedTenants: number;
  // infrastructure
  readonly aiUsage: number;
  readonly storageUsage: number;
  readonly apiUsage: number;
  readonly marketplaceRevenueMinor: number;
  // health
  readonly failedPayments: number;
  readonly failedJobs: number;
  readonly errorRate: number;
  readonly merchantHealthScore: number;
}

/** In-memory KPI accumulator. Apply methods are the only writes; `snapshot()` derives the public KPIs. */
export class PlatformKpis {
  private mrrMinor = 0;
  private revenueMinor = 0;
  private newTenants = 0;
  private activeTenants = 0;
  private trialTenants = 0;
  private churnedTenants = 0;
  private aiUsage = 0;
  private storageUsage = 0;
  private apiUsage = 0;
  private marketplaceRevenueMinor = 0;
  private failedPayments = 0;
  private failedJobs = 0;
  private requests = 0;
  private errors = 0;

  onTenantRegistered(): void { this.newTenants += 1; this.activeTenants += 1; }
  onTenantSuspended(): void { this.activeTenants = Math.max(0, this.activeTenants - 1); }
  onTenantReactivated(): void { this.activeTenants += 1; }
  onTrialStarted(): void { this.trialTenants += 1; }
  onSubscriptionActivated(mrrMinor: number): void { this.mrrMinor += Math.max(0, mrrMinor); if (this.trialTenants > 0) this.trialTenants -= 1; }
  onSubscriptionCancelled(mrrMinor: number): void { this.mrrMinor = Math.max(0, this.mrrMinor - Math.max(0, mrrMinor)); this.churnedTenants += 1; }
  onInvoicePaid(amountMinor: number): void { this.revenueMinor += Math.max(0, amountMinor); this.requests += 1; }
  onPaymentFailed(): void { this.failedPayments += 1; this.errors += 1; }
  onJobFailed(): void { this.failedJobs += 1; this.errors += 1; }
  onRequest(): void { this.requests += 1; }

  onUsage(resource: string, amount: number): void {
    const a = Math.max(0, amount);
    if (resource === "AI_TOKEN") this.aiUsage += a;
    else if (resource === "STORAGE") this.storageUsage += a;
    else if (resource === "API_REQUEST") { this.apiUsage += a; this.requests += a; }
    else if (resource === "MARKETPLACE_INSTALL") this.marketplaceRevenueMinor += a;
  }

  snapshot(): PlatformKpiSnapshot {
    const errorRate = this.requests === 0 ? 0 : Math.min(1, this.errors / this.requests);
    const merchantHealthScore = Math.max(0, Math.round(100 - errorRate * 100 - this.failedPayments));
    return {
      mrrMinor: this.mrrMinor,
      arrMinor: this.mrrMinor * 12,
      revenueMinor: this.revenueMinor,
      newTenants: this.newTenants,
      activeTenants: this.activeTenants,
      trialTenants: this.trialTenants,
      churnedTenants: this.churnedTenants,
      aiUsage: this.aiUsage,
      storageUsage: this.storageUsage,
      apiUsage: this.apiUsage,
      marketplaceRevenueMinor: this.marketplaceRevenueMinor,
      failedPayments: this.failedPayments,
      failedJobs: this.failedJobs,
      errorRate,
      merchantHealthScore,
    };
  }
}
