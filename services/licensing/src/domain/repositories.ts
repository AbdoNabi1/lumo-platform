import type { Credit } from "./credit";
import type { Invoice } from "./invoice";
import type { MerchantCapabilities } from "./merchant-capabilities";
import type { MerchantFeatureOverride } from "./merchant-feature-override";
import type { Plan } from "./plan";
import type { Subscription } from "./subscription";
import type { UsageCounter } from "./usage-counter";

/** Persists plans with their version history. Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface PlanRepository {
  save(plan: Plan, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<Plan | null>;
}

/** Persists subscriptions (one per tenant). */
export interface SubscriptionRepository {
  save(subscription: Subscription, tx?: unknown): Promise<void>;
  findByTenantRef(tenantRef: string, tx?: unknown): Promise<Subscription | null>;
}

/** Persists merchant-feature overrides + resolves the active override for a tenant×feature×level. */
export interface MerchantFeatureOverrideRepository {
  save(override: MerchantFeatureOverride, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<MerchantFeatureOverride | null>;
  findActive(tenantRef: string, featureKey: string, level: "platform" | "merchant", tx?: unknown): Promise<MerchantFeatureOverride | null>;
}

/** Persists merchant capabilities (the operational override layer; per tenant × feature). */
export interface MerchantCapabilitiesRepository {
  save(capability: MerchantCapabilities, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<MerchantCapabilities | null>;
}

/** Persists usage counters (per tenant × resource × period). */
export interface UsageCounterRepository {
  save(counter: UsageCounter, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<UsageCounter | null>;
}

/** Persists subscription invoices. */
export interface InvoiceRepository {
  save(invoice: Invoice, tx?: unknown): Promise<void>;
  findByNumber(number: string, tx?: unknown): Promise<Invoice | null>;
}

/** Persists credits. */
export interface CreditRepository {
  save(credit: Credit, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<Credit | null>;
}
