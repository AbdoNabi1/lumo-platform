import type { Clock, IdGenerator } from "@platform/contracts";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
import type { EventSerializer } from "@platform/domain-events";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type Subscriber,
} from "@platform/messaging";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { GrantCredit, IssueInvoice, MeterUsage, UpdateCredit, UpdateUsageCounter, type BillingDeps } from "./application/billing.use-cases";
import { AdvancePlan, AdvanceSubscription, ChangePlan, CheckEntitlement, ClearFeatureOverride, ComparePlanVersions, CreatePlan, EditPlanDraft, PreviewRenewal, RevokeMerchantCapability, SetFeatureOverride, SetMerchantCapability, SetSubscriptionPolicy, StartSubscription, type LicensingDeps } from "./application/licensing.use-cases";
import type { BillingCollectionPort, LedgerPostingPort } from "./application/ports";
import type { CreditRepository, InvoiceRepository, MerchantCapabilitiesRepository, MerchantFeatureOverrideRepository, PlanRepository, SubscriptionRepository, UsageCounterRepository } from "./domain/repositories";
import { DeferredBillingCollection, DeferredLedgerPosting } from "./infrastructure/deferred-billing-adapters";
import {
  InMemoryCreditRepository,
  InMemoryInvoiceRepository,
  InMemoryMerchantCapabilitiesRepository,
  InMemoryMerchantFeatureOverrideRepository,
  InMemoryPlanRepository,
  InMemorySubscriptionRepository,
  InMemoryUsageCounterRepository,
} from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { LicensingEventTranslator, LICENSING_PUBLISHED_EVENTS } from "./infrastructure/licensing-event-translator";
import {
  PrismaCreditRepository,
  PrismaInvoiceRepository,
  PrismaMerchantCapabilitiesRepository,
  PrismaMerchantFeatureOverrideRepository,
  PrismaPlanRepository,
  PrismaSubscriptionRepository,
  PrismaUsageCounterRepository,
} from "./infrastructure/prisma-repositories";
import { LicensingController } from "./interfaces/licensing.controller";

export interface LicensingWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Billing collection port (defaults to the deferred Payments stub, ADR-0012). */
  readonly billing?: BillingCollectionPort;
  /** Ledger posting port (defaults to the deferred Finance stub, ADR-0024). */
  readonly ledger?: LedgerPostingPort;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredLicensing {
  readonly licensing: LicensingController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

interface Repos {
  readonly plans: PlanRepository;
  readonly subscriptions: SubscriptionRepository;
  readonly overrides: MerchantFeatureOverrideRepository;
  readonly capabilities: MerchantCapabilitiesRepository;
  readonly counters: UsageCounterRepository;
  readonly invoices: InvoiceRepository;
  readonly credits: CreditRepository;
}

function buildController(repos: Repos, unitOfWork: TransactionalUnitOfWork<unknown>, deps: LicensingWiringDeps): LicensingController {
  const licensingBase: LicensingDeps = { plans: repos.plans, subscriptions: repos.subscriptions, overrides: repos.overrides, capabilities: repos.capabilities, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  const billingBase: BillingDeps = {
    counters: repos.counters,
    invoices: repos.invoices,
    credits: repos.credits,
    billing: deps.billing ?? new DeferredBillingCollection(deps.idGenerator),
    ledger: deps.ledger ?? new DeferredLedgerPosting(),
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };
  return new LicensingController({
    createPlan: new CreatePlan(licensingBase),
    editPlanDraft: new EditPlanDraft(licensingBase),
    advancePlan: new AdvancePlan(licensingBase),
    comparePlanVersions: new ComparePlanVersions(licensingBase),
    startSubscription: new StartSubscription(licensingBase),
    advanceSubscription: new AdvanceSubscription(licensingBase),
    changePlan: new ChangePlan(licensingBase),
    setFeatureOverride: new SetFeatureOverride(licensingBase),
    clearFeatureOverride: new ClearFeatureOverride(licensingBase),
    setMerchantCapability: new SetMerchantCapability(licensingBase),
    revokeMerchantCapability: new RevokeMerchantCapability(licensingBase),
    setSubscriptionPolicy: new SetSubscriptionPolicy(licensingBase),
    previewRenewal: new PreviewRenewal(licensingBase),
    checkEntitlement: new CheckEntitlement(licensingBase),
    meterUsage: new MeterUsage(billingBase),
    updateUsageCounter: new UpdateUsageCounter(billingBase),
    issueInvoice: new IssueInvoice(billingBase),
    grantCredit: new GrantCredit(billingBase),
    updateCredit: new UpdateCredit(billingBase),
  });
}

/** Composition root for the Licensing context. Prisma slice when `prisma` is present; else in-memory. */
export function wireLicensing(deps: LicensingWiringDeps): WiredLicensing {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireLicensing: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new LicensingEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "licensing" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const repos: Repos = {
      plans: new PrismaPlanRepository({ prisma: deps.prisma, outbox, context, tenantId }),
      subscriptions: new PrismaSubscriptionRepository({ prisma: deps.prisma, outbox, context, tenantId }),
      overrides: new PrismaMerchantFeatureOverrideRepository({ prisma: deps.prisma, outbox, context, tenantId }),
      capabilities: new PrismaMerchantCapabilitiesRepository({ prisma: deps.prisma, outbox, context, tenantId }),
      counters: new PrismaUsageCounterRepository({ prisma: deps.prisma, outbox, context, tenantId }),
      invoices: new PrismaInvoiceRepository({ prisma: deps.prisma, outbox, context, tenantId }),
      credits: new PrismaCreditRepository({ prisma: deps.prisma, outbox, context, tenantId }),
    };
    return { licensing: buildController(repos, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new LicensingEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "licensing" });
  const context = rootEventContext(deps.idGenerator);
  const repoDeps = { outbox: outboxWriter, context };
  const repos: Repos = {
    plans: new InMemoryPlanRepository(repoDeps),
    subscriptions: new InMemorySubscriptionRepository(repoDeps),
    overrides: new InMemoryMerchantFeatureOverrideRepository(repoDeps),
    capabilities: new InMemoryMerchantCapabilitiesRepository(repoDeps),
    counters: new InMemoryUsageCounterRepository(repoDeps),
    invoices: new InMemoryInvoiceRepository(repoDeps),
    credits: new InMemoryCreditRepository(repoDeps),
  };
  const controller = buildController(repos, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of LICENSING_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { licensing: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}
