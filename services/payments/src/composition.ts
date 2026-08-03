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
import { CapturePayment } from "./application/capture-payment.use-case";
import { CreatePaymentIntent } from "./application/create-payment-intent.use-case";
import { FailPayment } from "./application/fail-payment.use-case";
import { GetPaymentIntent } from "./application/get-payment-intent.use-case";
import {
  AdvancePayment,
  AuthorizePayment,
  CapturePaymentLifecycle,
  CreatePaymentIntentLifecycle,
  RefundPaymentLifecycle,
} from "./application/payment-lifecycle.use-cases";
import { RecordWebhook } from "./application/record-webhook.use-case";
import { RefundPayment } from "./application/refund-payment.use-case";
import { InMemoryPaymentIntentRepository } from "./infrastructure/in-memory-payment-intent-repository";
import {
  InMemoryFinanceAdapter,
  InMemoryNotificationAdapter,
  InMemoryOrdersAdapter,
  InMemoryPaymentProvider,
  InMemoryProcessedWebhookStore,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  PAYMENTS_PUBLISHED_EVENTS,
  PaymentEventTranslator,
} from "./infrastructure/payment-event-translator";
import { PaymentController } from "./interfaces/payment.controller";

export interface PaymentsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredPayments {
  readonly payments: PaymentController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/**
 * Composition root for the Payments context — wires the slice with in-memory adapters, including
 * an offline `PaymentProvider` stub (`@platform/contracts`) and the 3 reference-only outbound
 * ports (production swaps these for the real per-tenant PSP adapters + context adapters).
 */
export function wirePayments(deps: PaymentsWiringDeps): WiredPayments {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new PaymentEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "payments",
  });
  const context = rootEventContext(deps.idGenerator);

  const intents = new InMemoryPaymentIntentRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();

  const paymentProvider = new InMemoryPaymentProvider();
  const ordersPort = new InMemoryOrdersAdapter();
  const financePort = new InMemoryFinanceAdapter();
  const notifications = new InMemoryNotificationAdapter();
  const processedWebhooks = new InMemoryProcessedWebhookStore();

  const lifecycleDeps = {
    intents,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
    paymentProvider,
    ordersPort,
    financePort,
    notifications,
  };

  const controller = new PaymentController({
    createPaymentIntent: new CreatePaymentIntent({
      intents,
      unitOfWork,
      idGenerator: deps.idGenerator,
    }),
    capturePayment: new CapturePayment({
      intents,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    failPayment: new FailPayment({
      intents,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    refundPayment: new RefundPayment({
      intents,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    createPaymentIntentLifecycle: new CreatePaymentIntentLifecycle(lifecycleDeps),
    advancePayment: new AdvancePayment(lifecycleDeps),
    authorizePayment: new AuthorizePayment(lifecycleDeps),
    capturePaymentLifecycle: new CapturePaymentLifecycle(lifecycleDeps),
    refundPaymentLifecycle: new RefundPaymentLifecycle(lifecycleDeps),
    recordWebhook: new RecordWebhook({
      intents,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
      processedWebhooks,
    }),
    getPaymentIntent: new GetPaymentIntent({ intents }),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of PAYMENTS_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    payments: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
