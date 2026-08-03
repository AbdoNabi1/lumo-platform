import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Credit } from "../domain/credit";
import type { Invoice } from "../domain/invoice";
import type { MerchantCapabilities } from "../domain/merchant-capabilities";
import type { MerchantFeatureOverride } from "../domain/merchant-feature-override";
import type { Plan } from "../domain/plan";
import type { CreditRepository, InvoiceRepository, MerchantCapabilitiesRepository, MerchantFeatureOverrideRepository, PlanRepository, SubscriptionRepository, UsageCounterRepository } from "../domain/repositories";
import type { Subscription } from "../domain/subscription";
import type { UsageCounter } from "../domain/usage-counter";
import { CreditMapper, InvoiceMapper, MerchantCapabilitiesMapper, OverrideMapper, PlanMapper, SubscriptionMapper, UsageCounterMapper } from "./mappers";

export interface PrismaLicensingRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

function requireTx(tx: unknown): TransactionClient {
  if (tx === undefined || tx === null) throw new Error("Licensing repository.save requires the unit of work's transaction client (ADR-0003).");
  return tx as TransactionClient;
}

/** Production `PlanRepository` on the `licensing` schema (optimistic locking + same-tx outbox). */
export class PrismaPlanRepository implements PlanRepository {
  constructor(private readonly deps: PrismaLicensingRepositoryDeps) {}
  async save(plan: Plan, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = plan.id.toString();
    if (plan.version === 0) await client.plan.create({ data: PlanMapper.toRow(plan, this.deps.tenantId) });
    else {
      const updated = await client.plan.updateMany({ where: { id, tenantId: this.deps.tenantId, version: plan.version }, data: { ...PlanMapper.toUpdate(plan), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Plan ${id} was modified concurrently (expected version ${plan.version})`);
    }
    await this.deps.outbox.write(plan.pullDomainEvents(), this.deps.context, client);
  }
  async findByKey(key: string, tx?: unknown): Promise<Plan | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.plan.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : PlanMapper.toDomain(row);
  }
}

/** Production `SubscriptionRepository` (one per tenant). */
export class PrismaSubscriptionRepository implements SubscriptionRepository {
  constructor(private readonly deps: PrismaLicensingRepositoryDeps) {}
  async save(subscription: Subscription, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = subscription.id.toString();
    if (subscription.version === 0) await client.subscription.create({ data: SubscriptionMapper.toRow(subscription, this.deps.tenantId) });
    else {
      const updated = await client.subscription.updateMany({ where: { id, tenantId: this.deps.tenantId, version: subscription.version }, data: { ...SubscriptionMapper.toUpdate(subscription), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Subscription ${id} was modified concurrently (expected version ${subscription.version})`);
    }
    await this.deps.outbox.write(subscription.pullDomainEvents(), this.deps.context, client);
  }
  async findByTenantRef(tenantRef: string, tx?: unknown): Promise<Subscription | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.subscription.findFirst({ where: { tenantId: this.deps.tenantId, tenantRef } });
    return row === null ? null : SubscriptionMapper.toDomain(row);
  }
}

/** Production `MerchantFeatureOverrideRepository`. */
export class PrismaMerchantFeatureOverrideRepository implements MerchantFeatureOverrideRepository {
  constructor(private readonly deps: PrismaLicensingRepositoryDeps) {}
  async save(override: MerchantFeatureOverride, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = override.id.toString();
    if (override.version === 0) await client.merchantFeatureOverride.create({ data: OverrideMapper.toRow(override, this.deps.tenantId) });
    else {
      const updated = await client.merchantFeatureOverride.updateMany({ where: { id, tenantId: this.deps.tenantId, version: override.version }, data: { ...OverrideMapper.toUpdate(override), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Override ${id} was modified concurrently (expected version ${override.version})`);
    }
    await this.deps.outbox.write(override.pullDomainEvents(), this.deps.context, client);
  }
  async findByKey(key: string, tx?: unknown): Promise<MerchantFeatureOverride | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.merchantFeatureOverride.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : OverrideMapper.toDomain(row);
  }
  async findActive(tenantRef: string, featureKey: string, level: "platform" | "merchant", tx?: unknown): Promise<MerchantFeatureOverride | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.merchantFeatureOverride.findFirst({ where: { tenantId: this.deps.tenantId, tenantRef, featureKey, level, active: true } });
    return row === null ? null : OverrideMapper.toDomain(row);
  }
}

/** Production `MerchantCapabilitiesRepository`. */
export class PrismaMerchantCapabilitiesRepository implements MerchantCapabilitiesRepository {
  constructor(private readonly deps: PrismaLicensingRepositoryDeps) {}
  async save(capability: MerchantCapabilities, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = capability.id.toString();
    if (capability.version === 0) await client.merchantCapabilities.create({ data: MerchantCapabilitiesMapper.toRow(capability, this.deps.tenantId) });
    else {
      const updated = await client.merchantCapabilities.updateMany({ where: { id, tenantId: this.deps.tenantId, version: capability.version }, data: { ...MerchantCapabilitiesMapper.toUpdate(capability), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`MerchantCapabilities ${id} was modified concurrently (expected version ${capability.version})`);
    }
    await this.deps.outbox.write(capability.pullDomainEvents(), this.deps.context, client);
  }
  async findByKey(key: string, tx?: unknown): Promise<MerchantCapabilities | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.merchantCapabilities.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : MerchantCapabilitiesMapper.toDomain(row);
  }
}

/** Production `UsageCounterRepository`. */
export class PrismaUsageCounterRepository implements UsageCounterRepository {
  constructor(private readonly deps: PrismaLicensingRepositoryDeps) {}
  async save(counter: UsageCounter, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = counter.id.toString();
    if (counter.version === 0) await client.usageCounter.create({ data: UsageCounterMapper.toRow(counter, this.deps.tenantId) });
    else {
      const updated = await client.usageCounter.updateMany({ where: { id, tenantId: this.deps.tenantId, version: counter.version }, data: { ...UsageCounterMapper.toUpdate(counter), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`UsageCounter ${id} was modified concurrently (expected version ${counter.version})`);
    }
    await this.deps.outbox.write(counter.pullDomainEvents(), this.deps.context, client);
  }
  async findByKey(key: string, tx?: unknown): Promise<UsageCounter | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.usageCounter.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : UsageCounterMapper.toDomain(row);
  }
}

/** Production `InvoiceRepository`. */
export class PrismaInvoiceRepository implements InvoiceRepository {
  constructor(private readonly deps: PrismaLicensingRepositoryDeps) {}
  async save(invoice: Invoice, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = invoice.id.toString();
    if (invoice.version === 0) await client.invoice.create({ data: InvoiceMapper.toRow(invoice, this.deps.tenantId) });
    else {
      const updated = await client.invoice.updateMany({ where: { id, tenantId: this.deps.tenantId, version: invoice.version }, data: { ...InvoiceMapper.toUpdate(invoice), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Invoice ${id} was modified concurrently (expected version ${invoice.version})`);
    }
    await this.deps.outbox.write(invoice.pullDomainEvents(), this.deps.context, client);
  }
  async findByNumber(number: string, tx?: unknown): Promise<Invoice | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.invoice.findFirst({ where: { tenantId: this.deps.tenantId, number } });
    return row === null ? null : InvoiceMapper.toDomain(row);
  }
}

/** Production `CreditRepository`. */
export class PrismaCreditRepository implements CreditRepository {
  constructor(private readonly deps: PrismaLicensingRepositoryDeps) {}
  async save(credit: Credit, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = credit.id.toString();
    if (credit.version === 0) await client.credit.create({ data: CreditMapper.toRow(credit, this.deps.tenantId) });
    else {
      const updated = await client.credit.updateMany({ where: { id, tenantId: this.deps.tenantId, version: credit.version }, data: { ...CreditMapper.toUpdate(credit), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Credit ${id} was modified concurrently (expected version ${credit.version})`);
    }
    await this.deps.outbox.write(credit.pullDomainEvents(), this.deps.context, client);
  }
  async findByKey(key: string, tx?: unknown): Promise<Credit | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.credit.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : CreditMapper.toDomain(row);
  }
}
