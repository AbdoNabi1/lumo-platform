import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import {
  PrismaOutboxStore,
  PrismaUnitOfWork,
  type Database,
  type TransactionClient,
} from "@platform/db";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type EventContext,
  type Subscriber,
} from "@platform/messaging";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { CapturePayment } from "./application/capture-payment.use-case";
import { CreatePaymentIntent } from "./application/create-payment-intent.use-case";
import { FailPayment } from "./application/fail-payment.use-case";
import { GetPaymentIntent } from "./application/get-payment-intent.use-case";
import {
  AdvancePayment,
  CapturePaymentLifecycle,
  CreatePaymentIntentLifecycle,
  type LifecycleDeps,
  RefundPaymentLifecycle,
} from "./application/payment-lifecycle.use-cases";
import { RecordWebhook } from "./application/record-webhook.use-case";
import { RefundPayment } from "./application/refund-payment.use-case";
import type { PaymentIntentRepository } from "./domain/payment-intent-repository";
import { InMemoryPaymentIntentRepository } from "./infrastructure/in-memory-payment-intent-repository";
import {
  InMemoryFinancePort,
  InMemoryNotificationPort,
  InMemoryOrdersPort,
  InMemoryPaymentProvider,
  InMemoryProcessedWebhookStore,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PaymentEventTranslator } from "./infrastructure/payment-event-translator";
import { PrismaPaymentIntentRepository } from "./infrastructure/prisma-payment-intent-repository";
import { PaymentController } from "./interfaces/payment.controller";

export interface PaymentsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Integration Sprint — this context had NO prisma branch at all until now). */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredPayments {
  readonly payments: PaymentController;
  /**
   * The typed, machine-consumable command surface for a cross-context orchestrator (the purchase
   * saga) — see `WiredPromotions.queries`'s doc comment (`@platform/promotions`) for why this is
   * separate from `payments`. Commands, not pure reads, but the same seam.
   */
  readonly activities: {
    readonly createPaymentIntent: CreatePaymentIntent;
    readonly capturePayment: CapturePayment;
    readonly failPayment: FailPayment;
    readonly refundPayment: RefundPayment;
    readonly getPaymentIntent: GetPaymentIntent;
  };
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(
  intents: PaymentIntentRepository,
  unitOfWork: TransactionalUnitOfWork<unknown>,
  deps: PaymentsWiringDeps,
): { controller: PaymentController; activities: WiredPayments["activities"] } {
  const shared = { intents, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };

  // Outbound ports — production swaps these for the real PSP/Orders/Finance/Notifications adapters.
  // NOT wired to real cross-context adapters here: the purchase saga uses the plain commands below
  // (createPaymentIntent/capturePayment/...), which publish through the outbox to the ALREADY-REAL
  // `payments.payment_intent.captured` Kafka consumer (`ordersConsumerModule` in apps/runtime) —
  // wiring these *Lifecycle ports for real too would create a second, redundant integration path
  // for the same fact (duplicate orchestration), so they stay in-memory/unused by the saga.
  const lifecycle: LifecycleDeps = {
    ...shared,
    psp: new InMemoryPaymentProvider(),
    orders: new InMemoryOrdersPort(),
    finance: new InMemoryFinancePort(),
    notifications: new InMemoryNotificationPort(),
    providerName: "stub",
  };

  const createPaymentIntent = new CreatePaymentIntent({
    intents,
    unitOfWork,
    idGenerator: deps.idGenerator,
  });
  const capturePayment = new CapturePayment(shared);
  const failPayment = new FailPayment(shared);
  const refundPayment = new RefundPayment(shared);
  const getPaymentIntent = new GetPaymentIntent({ intents });

  const controller = new PaymentController({
    createPaymentIntent,
    capturePayment,
    failPayment,
    refundPayment,
    createIntentLifecycle: new CreatePaymentIntentLifecycle(lifecycle),
    advancePayment: new AdvancePayment(lifecycle),
    captureLifecycle: new CapturePaymentLifecycle(lifecycle),
    refundLifecycle: new RefundPaymentLifecycle(lifecycle),
    recordWebhook: new RecordWebhook({
      ...shared,
      processedWebhooks: new InMemoryProcessedWebhookStore(),
    }),
  });

  return {
    controller,
    activities: {
      createPaymentIntent,
      capturePayment,
      failPayment,
      refundPayment,
      getPaymentIntent,
    },
  };
}

const PUBLISHED_EVENT_TYPES = [
  "payments.payment_intent.captured.v1",
  "payments.payment_intent.failed.v1",
  "payments.payment_intent.refunded.v1",
  "payments.intent.created.v1",
  "payments.intent.authorized.v1",
  "payments.intent.capture_requested.v1",
  "payments.intent.captured.v1",
  "payments.intent.failed.v1",
  "payments.intent.cancelled.v1",
  "payments.intent.expired.v1",
  "payments.intent.refunded.v1",
  "payments.refund.requested.v1",
  "payments.refund.completed.v1",
  "payments.refund.failed.v1",
  "payments.webhook.received.v1",
] as const;

/** Composition root for the Payments context. Prisma slice when `prisma` is present; else in-memory. */
export function wirePayments(deps: PaymentsWiringDeps): WiredPayments {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) {
      throw new Error("wirePayments: tenantId is required when prisma is provided (ADR-0008).");
    }
    const outbox = new OutboxWriter<TransactionClient>({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new PaymentEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "payments",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const intents = new PrismaPaymentIntentRepository({
      prisma: deps.prisma,
      outbox,
      context,
      tenantId,
    });
    const { controller, activities } = buildController(
      intents,
      new PrismaUnitOfWork(deps.prisma),
      deps,
    );
    return {
      payments: controller,
      activities,
      drainOutbox: async () => 0,
      deliveredEventTypes: [],
    };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new PaymentEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "payments",
  });
  const context: EventContext = rootEventContext(deps.idGenerator);

  const intents = new InMemoryPaymentIntentRepository({ outbox: outboxWriter, context });
  const { controller, activities } = buildController(intents, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of PUBLISHED_EVENT_TYPES) {
    bus.subscribe(type, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    payments: controller,
    activities,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
