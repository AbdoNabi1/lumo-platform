import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Credit } from "../domain/credit";
import type { Invoice } from "../domain/invoice";
import type { MerchantCapabilities } from "../domain/merchant-capabilities";
import type { MerchantFeatureOverride } from "../domain/merchant-feature-override";
import type { Plan } from "../domain/plan";
import type { CreditRepository, InvoiceRepository, MerchantCapabilitiesRepository, MerchantFeatureOverrideRepository, PlanRepository, SubscriptionRepository, UsageCounterRepository } from "../domain/repositories";
import type { Subscription } from "../domain/subscription";
import type { UsageCounter } from "../domain/usage-counter";

export interface InMemoryLicensingRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `PlanRepository`. */
export class InMemoryPlanRepository implements PlanRepository {
  private readonly store = new Map<string, Plan>();
  constructor(private readonly deps: InMemoryLicensingRepositoryDeps) {}
  async save(plan: Plan, tx?: unknown): Promise<void> {
    this.store.set(plan.key, plan);
    await this.deps.outbox.write(plan.pullDomainEvents(), this.deps.context, tx);
  }
  async findByKey(key: string): Promise<Plan | null> {
    return this.store.get(key) ?? null;
  }
}

/** In-memory `SubscriptionRepository` (one per tenant). */
export class InMemorySubscriptionRepository implements SubscriptionRepository {
  private readonly store = new Map<string, Subscription>();
  constructor(private readonly deps: InMemoryLicensingRepositoryDeps) {}
  async save(subscription: Subscription, tx?: unknown): Promise<void> {
    this.store.set(subscription.tenantRef, subscription);
    await this.deps.outbox.write(subscription.pullDomainEvents(), this.deps.context, tx);
  }
  async findByTenantRef(tenantRef: string): Promise<Subscription | null> {
    return this.store.get(tenantRef) ?? null;
  }
}

/** In-memory `MerchantFeatureOverrideRepository`. */
export class InMemoryMerchantFeatureOverrideRepository implements MerchantFeatureOverrideRepository {
  private readonly store = new Map<string, MerchantFeatureOverride>();
  constructor(private readonly deps: InMemoryLicensingRepositoryDeps) {}
  async save(override: MerchantFeatureOverride, tx?: unknown): Promise<void> {
    this.store.set(override.key, override);
    await this.deps.outbox.write(override.pullDomainEvents(), this.deps.context, tx);
  }
  async findByKey(key: string): Promise<MerchantFeatureOverride | null> {
    return this.store.get(key) ?? null;
  }
  async findActive(tenantRef: string, featureKey: string, level: "platform" | "merchant"): Promise<MerchantFeatureOverride | null> {
    const found = this.store.get(`${tenantRef}:${featureKey}:${level}`);
    return found !== undefined && found.active ? found : null;
  }
}

/** In-memory `MerchantCapabilitiesRepository`. */
export class InMemoryMerchantCapabilitiesRepository implements MerchantCapabilitiesRepository {
  private readonly store = new Map<string, MerchantCapabilities>();
  constructor(private readonly deps: InMemoryLicensingRepositoryDeps) {}
  async save(capability: MerchantCapabilities, tx?: unknown): Promise<void> {
    this.store.set(capability.key, capability);
    await this.deps.outbox.write(capability.pullDomainEvents(), this.deps.context, tx);
  }
  async findByKey(key: string): Promise<MerchantCapabilities | null> {
    return this.store.get(key) ?? null;
  }
}

/** In-memory `UsageCounterRepository`. */
export class InMemoryUsageCounterRepository implements UsageCounterRepository {
  private readonly store = new Map<string, UsageCounter>();
  constructor(private readonly deps: InMemoryLicensingRepositoryDeps) {}
  async save(counter: UsageCounter, tx?: unknown): Promise<void> {
    this.store.set(counter.key, counter);
    await this.deps.outbox.write(counter.pullDomainEvents(), this.deps.context, tx);
  }
  async findByKey(key: string): Promise<UsageCounter | null> {
    return this.store.get(key) ?? null;
  }
}

/** In-memory `InvoiceRepository`. */
export class InMemoryInvoiceRepository implements InvoiceRepository {
  private readonly store = new Map<string, Invoice>();
  constructor(private readonly deps: InMemoryLicensingRepositoryDeps) {}
  async save(invoice: Invoice, tx?: unknown): Promise<void> {
    this.store.set(invoice.number, invoice);
    await this.deps.outbox.write(invoice.pullDomainEvents(), this.deps.context, tx);
  }
  async findByNumber(number: string): Promise<Invoice | null> {
    return this.store.get(number) ?? null;
  }
}

/** In-memory `CreditRepository`. */
export class InMemoryCreditRepository implements CreditRepository {
  private readonly store = new Map<string, Credit>();
  constructor(private readonly deps: InMemoryLicensingRepositoryDeps) {}
  async save(credit: Credit, tx?: unknown): Promise<void> {
    this.store.set(credit.key, credit);
    await this.deps.outbox.write(credit.pullDomainEvents(), this.deps.context, tx);
  }
  async findByKey(key: string): Promise<Credit | null> {
    return this.store.get(key) ?? null;
  }
}
