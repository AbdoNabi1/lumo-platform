import type { Clock, IdGenerator } from "@platform/contracts";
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
import {
  CollectInvoice,
  ConsumeCredit,
  CreateInvoice,
  ExpireCredit,
  GrantCredit,
  IssueInvoice,
} from "./application/billing.use-cases";
import {
  ActivateSubscription,
  ArchivePlanVersion,
  CancelSubscription,
  ClonePlanVersion,
  ComparePlanVersions,
  CreatePlan,
  CreatePlanDraft,
  CreateSubscription,
  GetUsageCounter,
  GrantMerchantCapability,
  PauseSubscription,
  PreviewRenewal,
  PublishPlanVersion,
  RecordUsage,
  RepinSubscription,
  ResumeSubscription,
  RevokeMerchantCapability,
  RollbackPlan,
  SchedulePlanVersion,
  SetMerchantFeatureOverride,
} from "./application/licensing.use-cases";
import {
  InMemoryFinanceLedgerAdapter,
  InMemoryPaymentsAdapter,
} from "./infrastructure/deferred-billing-adapters";
import {
  InMemoryCreditRepository,
  InMemoryInvoiceRepository,
  InMemoryMerchantCapabilitiesRepository,
  InMemoryMerchantFeatureOverrideRepository,
  InMemoryPlanRepository,
  InMemoryProcessedUsageRecordStore,
  InMemorySubscriptionRepository,
  InMemoryUsageCounterRepository,
} from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  LICENSING_PUBLISHED_EVENTS,
  LicensingEventTranslator,
} from "./infrastructure/licensing-event-translator";
import { LicensingController } from "./interfaces/licensing.controller";

export interface LicensingWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredLicensing {
  readonly licensing: LicensingController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Licensing context — wires the slice with in-memory adapters. */
export function wireLicensing(deps: LicensingWiringDeps): WiredLicensing {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new LicensingEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "licensing",
  });
  const context = rootEventContext(deps.idGenerator);

  const plans = new InMemoryPlanRepository({ outbox: outboxWriter, context });
  const subscriptions = new InMemorySubscriptionRepository({ outbox: outboxWriter, context });
  const merchantFeatureOverrides = new InMemoryMerchantFeatureOverrideRepository({
    outbox: outboxWriter,
    context,
  });
  const merchantCapabilities = new InMemoryMerchantCapabilitiesRepository({
    outbox: outboxWriter,
    context,
  });
  const usageCounters = new InMemoryUsageCounterRepository({ outbox: outboxWriter, context });
  const credits = new InMemoryCreditRepository({ outbox: outboxWriter, context });
  const invoices = new InMemoryInvoiceRepository({ outbox: outboxWriter, context });
  const processedUsageRecords = new InMemoryProcessedUsageRecordStore();
  const unitOfWork = new InMemoryUnitOfWork();
  const payments = new InMemoryPaymentsAdapter();
  const financeLedger = new InMemoryFinanceLedgerAdapter();

  const licensingDeps = {
    plans,
    subscriptions,
    merchantFeatureOverrides,
    merchantCapabilities,
    usageCounters,
    processedUsageRecords,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };
  const billingDeps = {
    invoices,
    credits,
    payments,
    financeLedger,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };

  const controller = new LicensingController({
    createPlan: new CreatePlan(licensingDeps),
    createPlanDraft: new CreatePlanDraft(licensingDeps),
    schedulePlanVersion: new SchedulePlanVersion(licensingDeps),
    publishPlanVersion: new PublishPlanVersion(licensingDeps),
    rollbackPlan: new RollbackPlan(licensingDeps),
    clonePlanVersion: new ClonePlanVersion(licensingDeps),
    archivePlanVersion: new ArchivePlanVersion(licensingDeps),
    comparePlanVersions: new ComparePlanVersions(licensingDeps),
    createSubscription: new CreateSubscription(licensingDeps),
    repinSubscription: new RepinSubscription(licensingDeps),
    activateSubscription: new ActivateSubscription(licensingDeps),
    pauseSubscription: new PauseSubscription(licensingDeps),
    resumeSubscription: new ResumeSubscription(licensingDeps),
    cancelSubscription: new CancelSubscription(licensingDeps),
    previewRenewal: new PreviewRenewal(licensingDeps),
    setMerchantFeatureOverride: new SetMerchantFeatureOverride(licensingDeps),
    grantMerchantCapability: new GrantMerchantCapability(licensingDeps),
    revokeMerchantCapability: new RevokeMerchantCapability(licensingDeps),
    recordUsage: new RecordUsage(licensingDeps),
    getUsageCounter: new GetUsageCounter(licensingDeps),
    createInvoice: new CreateInvoice(billingDeps),
    issueInvoice: new IssueInvoice(billingDeps),
    collectInvoice: new CollectInvoice(billingDeps),
    grantCredit: new GrantCredit(billingDeps),
    consumeCredit: new ConsumeCredit(billingDeps),
    expireCredit: new ExpireCredit(billingDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of LICENSING_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    licensing: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
