import type { AccessControl, Authenticator, Clock, IdGenerator } from "@platform/contracts";
import { SystemClock } from "@platform/clock";
import {
  createPrismaClient,
  PrismaDeadLetterStore,
  PrismaOutboxStore,
  PrismaProcessedEventStore,
  PrismaUnitOfWork,
  type Database,
} from "@platform/db";
import { JsonEventSerializer, type EventSerializer } from "@platform/domain-events";
import { HealthRegistry } from "@platform/health";
import { CryptoIdGenerator } from "@platform/id";
import {
  createKafkaClient,
  DeadLetterPublisher,
  KafkaConsumerRuntime,
  KafkaMessageProducer,
  type Kafka,
  type MessagingMetrics,
} from "@platform/kafka";
import { OutboxWriter, rootEventContext } from "@platform/messaging";
import {
  CreateFulfillment,
  FulfillmentEventTranslator,
  InMemoryNotificationPort as InMemoryFulfillmentNotificationPort,
  OrderPaymentReceivedConsumer,
  PrismaFulfillmentOrderRepository,
  type OrderPaymentReceivedPayload,
} from "@platform/fulfillment";
import {
  OrderPaymentReceivedConsumer as FinanceOrderPaymentReceivedConsumer,
  type OrderPaymentReceivedPayload as FinanceOrderPaymentReceivedPayload,
} from "@platform/finance";
import {
  MarkOrderPaid,
  OrderEventTranslator,
  PaymentCapturedConsumer,
  PrismaOrderRepository,
  type PaymentCapturedPayload,
} from "@platform/orders";
import {
  createRedis,
  RedisDistributedLock,
  RedisIdempotencyKeyStore,
  RedisRateLimiter,
  type RedisHandle,
} from "@platform/redis";
import { CachedAccessControl, JwtVerifier, KetoAccessControl } from "@platform/auth";
import { logger, type Logger } from "@platform/utils";
import {
  RealInventoryValidationPort,
  RealOrdersNotificationPort,
  RealPricingValidationPort,
  RealPromotionsPort,
  RealPromotionValidationPort,
  RealShippingCalculationPort,
  RealTaxCalculationPort,
} from "@platform/admin";
import { wireCatalog } from "@platform/catalog";
import { wireCheckout } from "@platform/checkout";
import { wireCoupons } from "@platform/coupons";
import { wireFinance } from "@platform/finance";
import { wireInventory } from "@platform/inventory";
import { wireNotifications } from "@platform/notifications";
import { wireOrders } from "@platform/orders";
import { type CapturePayment, wirePayments } from "@platform/payments";
import { wirePricing } from "@platform/pricing";
import { wirePromotions } from "@platform/promotions";
import { ShipmentShippedConsumer, type ShipmentCarrierAcceptedPayload } from "./notifications/shipment-shipped.consumer";
import { RuntimePurchaseSagaActivities } from "./purchase-saga-activities";
import type { RuntimeConfig } from "./config";

/**
 * The production composition root (Sprint 2.9, D-050). EVERY dependency is wired here — no
 * application code instantiates infrastructure. All clients are lazy (Prisma/Redis/Kafka
 * connect on first use), so building the graph is side-effect-free and testable without Docker;
 * `connect`/`start` happens only in the entrypoints.
 *
 * Secure defaults: authentication REQUIRES a configured JWKS issuer (no fake identity, per
 * Sprint 2.7); authorization outside `local` REQUIRES Keto — a missing authorization backend
 * fails composition, never falls open.
 */
export interface RuntimeCore {
  readonly config: RuntimeConfig;
  readonly logger: Logger;
  readonly clock: Clock;
  readonly idGenerator: IdGenerator;
  readonly prisma: Database;
  readonly redis: RedisHandle;
  readonly kafka: Kafka;
  readonly serializer: EventSerializer;
  readonly authenticator: Authenticator;
  readonly accessControl: AccessControl;
  readonly rateLimiter: RedisRateLimiter;
  readonly idempotencyKeys: RedisIdempotencyKeyStore;
  readonly distributedLock: RedisDistributedLock;
  readonly health: HealthRegistry;
}

export function buildRuntimeCore(config: RuntimeConfig): RuntimeCore {
  const clock = new SystemClock();
  const idGenerator = new CryptoIdGenerator();
  const prisma = createPrismaClient({
    url: config.DATABASE_URL,
    logQueries: false,
  } as Parameters<typeof createPrismaClient>[0]);
  const redis = createRedis({
    url: config.REDIS_URL,
    keyPrefix: config.REDIS_KEY_PREFIX,
  } as Parameters<typeof createRedis>[0]);
  const kafka = createKafkaClient({
    brokers: config.KAFKA_BROKERS.split(","),
    clientId: config.KAFKA_CLIENT_ID,
  });

  // JSON envelope serializer: byte-compatible with everything written so far; the Apicurio
  // Avro/Protobuf serializer replaces it behind the same contract in the schema-registry sprint.
  const serializer: EventSerializer = new JsonEventSerializer();

  // AUTH_ISSUER_URL + AUTH_JWKS_URL are required by the config schema (loadRuntimeConfig fails
  // closed if absent) — no fake identity provider (D-048).
  const authenticator = new JwtVerifier({
    issuer: config.AUTH_ISSUER_URL,
    audience: config.AUTH_AUDIENCE,
    jwksUrl: config.AUTH_JWKS_URL,
    logger,
  });

  let accessControl: AccessControl;
  if (config.KETO_READ_URL !== undefined) {
    accessControl = new CachedAccessControl(
      new KetoAccessControl({
        readUrl: config.KETO_READ_URL,
        fetch: async (url, init) => fetch(url, init),
        logger,
      }),
      redis.cache,
    );
  } else {
    // KETO_READ_URL undefined ⇒ APP_ENV=local: the config schema fails closed outside local, so
    // this branch is only reachable locally. Local-only permissive escape hatch.
    accessControl = { authorize: async () => true };
    logger.warn("authorization is permissive: KETO_READ_URL unset and APP_ENV=local");
  }

  const health = new HealthRegistry();
  health.register({
    name: "postgres",
    probe: async () => {
      await prisma.$queryRawUnsafe("SELECT 1");
    },
  });
  health.register(redis.healthCheck());

  return {
    config,
    logger,
    clock,
    idGenerator,
    prisma,
    redis,
    kafka,
    serializer,
    authenticator,
    accessControl,
    rateLimiter: new RedisRateLimiter(redis.client),
    idempotencyKeys: new RedisIdempotencyKeyStore(redis.client),
    distributedLock: new RedisDistributedLock(redis.client),
    health,
  };
}

/**
 * Production Orders slice for the worker: Prisma repository + tx-scoped outbox (ADR-0003) +
 * `MarkOrderPaid` use case + the payments-captured consumer — activities/consumers call the
 * APPLICATION layer only. Tenant scope per ADR-0008: single-tenant deployments pin the
 * configured tenant; multi-tenant consumer sharding is the Tenancy-context follow-up (G-23).
 */
export function buildPaymentCapturedRuntime(
  core: RuntimeCore,
  metrics?: MessagingMetrics,
): {
  readonly runtime: KafkaConsumerRuntime<PaymentCapturedPayload>;
  readonly producer: KafkaMessageProducer;
} {
  const consumerGroup = "orders.payment-captured";
  const outbox = new OutboxWriter({
    store: new PrismaOutboxStore(core.prisma),
    translator: new OrderEventTranslator(),
    serializer: core.serializer,
    clock: core.clock,
    producer: "orders",
  });
  const orders = new PrismaOrderRepository({
    prisma: core.prisma,
    outbox,
    context: rootEventContext(core.idGenerator, core.config.TENANT_DEFAULT_ID),
    tenantId: core.config.TENANT_DEFAULT_ID,
  });
  const markOrderPaid = new MarkOrderPaid({
    orders,
    unitOfWork: new PrismaUnitOfWork(core.prisma),
    idGenerator: core.idGenerator,
    clock: core.clock,
  });
  const producer = new KafkaMessageProducer(core.kafka);
  const runtime = new KafkaConsumerRuntime({
    kafka: core.kafka,
    handler: new PaymentCapturedConsumer({ markOrderPaid, logger: core.logger }),
    consumerGroup,
    serializer: core.serializer,
    processedEvents: new PrismaProcessedEventStore(core.prisma, consumerGroup),
    deadLetters: new DeadLetterPublisher({
      publisher: producer,
      store: new PrismaDeadLetterStore(core.prisma, consumerGroup, core.idGenerator),
      clock: core.clock,
    }),
    retryPublisher: producer,
    clock: core.clock,
    logger: core.logger,
    metrics,
  });
  // The producer is returned so the entrypoint can disconnect it on shutdown (F4).
  return { runtime, producer };
}

/**
 * Production Fulfillment slice for the worker (Integration Sprint — Customer Purchase Flow):
 * `orders.order.payment_received` → `CreateFulfillment`, the same tx-scoped-outbox + Postgres-inbox
 * + retry/DLQ `KafkaConsumerRuntime` pipeline `buildPaymentCapturedRuntime` already established.
 * Fulfillment's own `NotificationPort` stays the no-op stub `wireFulfillment`'s own Prisma slice
 * already uses unconditionally (see `@platform/fulfillment`'s barrel doc) — a real adapter needs a
 * customerRef the `FulfillmentOrder`/`Shipment` aggregates don't carry yet, a separately-tracked gap.
 */
export function buildFulfillmentTriggerRuntime(
  core: RuntimeCore,
  metrics?: MessagingMetrics,
): {
  readonly runtime: KafkaConsumerRuntime<OrderPaymentReceivedPayload>;
  readonly producer: KafkaMessageProducer;
} {
  const consumerGroup = "fulfillment.order-payment-received";
  const outbox = new OutboxWriter({
    store: new PrismaOutboxStore(core.prisma),
    translator: new FulfillmentEventTranslator(),
    serializer: core.serializer,
    clock: core.clock,
    producer: "fulfillment",
  });
  const fulfillments = new PrismaFulfillmentOrderRepository({
    prisma: core.prisma,
    outbox,
    context: rootEventContext(core.idGenerator, core.config.TENANT_DEFAULT_ID),
    tenantId: core.config.TENANT_DEFAULT_ID,
  });
  const createFulfillment = new CreateFulfillment({
    fulfillments,
    unitOfWork: new PrismaUnitOfWork(core.prisma),
    idGenerator: core.idGenerator,
    clock: core.clock,
    notifications: new InMemoryFulfillmentNotificationPort(),
  });
  const producer = new KafkaMessageProducer(core.kafka);
  const runtime = new KafkaConsumerRuntime({
    kafka: core.kafka,
    handler: new OrderPaymentReceivedConsumer({ createFulfillment, logger: core.logger }),
    consumerGroup,
    serializer: core.serializer,
    processedEvents: new PrismaProcessedEventStore(core.prisma, consumerGroup),
    deadLetters: new DeadLetterPublisher({
      publisher: producer,
      store: new PrismaDeadLetterStore(core.prisma, consumerGroup, core.idGenerator),
      clock: core.clock,
    }),
    retryPublisher: producer,
    clock: core.clock,
    logger: core.logger,
    metrics,
  });
  return { runtime, producer };
}

/**
 * Production Finance ledger-posting slice for the worker (Integration Sprint — Customer Purchase
 * Flow, Finance leg): `orders.order.payment_received` → `PostOrderPaidJournal` (revenue
 * recognition). Reuses `wireFinance`'s full Prisma composition (repos + tx-scoped outbox) rather
 * than hand-wiring a `JournalRepository` directly — unlike Orders/Fulfillment's slices, Finance's
 * own composition root already assembles everything the use case needs via `.activities`.
 */
export function buildFinanceLedgerRuntime(
  core: RuntimeCore,
  metrics?: MessagingMetrics,
): {
  readonly runtime: KafkaConsumerRuntime<FinanceOrderPaymentReceivedPayload>;
  readonly producer: KafkaMessageProducer;
} {
  const consumerGroup = "finance.order-payment-received";
  const finance = wireFinance({
    serializer: core.serializer,
    idGenerator: core.idGenerator,
    clock: core.clock,
    prisma: core.prisma,
    tenantId: core.config.TENANT_DEFAULT_ID,
  });
  const producer = new KafkaMessageProducer(core.kafka);
  const runtime = new KafkaConsumerRuntime({
    kafka: core.kafka,
    handler: new FinanceOrderPaymentReceivedConsumer({
      postOrderPaidJournal: finance.activities.postOrderPaidJournal,
      logger: core.logger,
    }),
    consumerGroup,
    serializer: core.serializer,
    processedEvents: new PrismaProcessedEventStore(core.prisma, consumerGroup),
    deadLetters: new DeadLetterPublisher({
      publisher: producer,
      store: new PrismaDeadLetterStore(core.prisma, consumerGroup, core.idGenerator),
      clock: core.clock,
    }),
    retryPublisher: producer,
    clock: core.clock,
    logger: core.logger,
    metrics,
  });
  return { runtime, producer };
}

/**
 * Production Shipping→Notifications slice for the worker (Integration Sprint, architecture
 * correction 2026-07-26): `shipping.carrier.accepted` → `ShipmentShippedConsumer` → Notifications,
 * with the `customerRef` resolved via Orders' `GetOrder` (Shipment deliberately carries none — see
 * `ShipmentShippedConsumer`'s doc). Same `KafkaConsumerRuntime` pipeline as every other consumer
 * this sprint built; composed here because the consumer needs two contexts, not one.
 */
export function buildShipmentNotificationRuntime(
  core: RuntimeCore,
  metrics?: MessagingMetrics,
): {
  readonly runtime: KafkaConsumerRuntime<ShipmentCarrierAcceptedPayload>;
  readonly producer: KafkaMessageProducer;
} {
  const consumerGroup = "notifications.shipment-carrier-accepted";
  const tenantId = core.config.TENANT_DEFAULT_ID;
  const base = { serializer: core.serializer, idGenerator: core.idGenerator, clock: core.clock, prisma: core.prisma, tenantId };
  const notifications = wireNotifications(base);
  const orders = wireOrders(base);
  const producer = new KafkaMessageProducer(core.kafka);
  const runtime = new KafkaConsumerRuntime({
    kafka: core.kafka,
    handler: new ShipmentShippedConsumer({
      createNotification: notifications.activities.createNotification,
      getOrder: orders.queries.getOrder,
      logger: core.logger,
    }),
    consumerGroup,
    serializer: core.serializer,
    processedEvents: new PrismaProcessedEventStore(core.prisma, consumerGroup),
    deadLetters: new DeadLetterPublisher({
      publisher: producer,
      store: new PrismaDeadLetterStore(core.prisma, consumerGroup, core.idGenerator),
      clock: core.clock,
    }),
    retryPublisher: producer,
    clock: core.clock,
    logger: core.logger,
    metrics,
  });
  return { runtime, producer };
}

/**
 * Wires every context the purchase saga touches (Integration Sprint — Customer Purchase Flow).
 * Mirrors `apps/admin/src/composition.ts`'s wiring order (Promotions/Coupons before Checkout) and
 * reuses the SAME real cross-context adapter classes from `@platform/admin` — this is a second,
 * independent composition ROOT (this app's worker/HTTP process, not the admin backoffice process),
 * not a second implementation of any adapter (`no-cross-service-internals` still forbids any
 * service importing another service directly; every real adapter continues to live in exactly one
 * place, `apps/admin/src/infrastructure/cross-context-ports.ts`, and is imported here). Extracted
 * so both the Temporal worker (`buildPurchaseSagaActivities`) and the HTTP saga trigger
 * (`buildPurchaseSagaTrigger`) share one wiring instead of duplicating it.
 */
function wirePurchaseSagaContexts(core: RuntimeCore) {
  const tenantId = core.config.TENANT_DEFAULT_ID;
  const base = { serializer: core.serializer, idGenerator: core.idGenerator, clock: core.clock, prisma: core.prisma, tenantId };

  const catalog = wireCatalog(base);
  const promotions = wirePromotions(base);
  const coupons = wireCoupons({ ...base, promotions: new RealPromotionsPort(promotions.queries.checkPromotionActive) });
  const pricing = wirePricing(base);
  const inventory = wireInventory(base);
  const finance = wireFinance(base);
  const checkout = wireCheckout({
    ...base,
    inventory: new RealInventoryValidationPort(inventory.queries.checkAvailability),
    pricing: new RealPricingValidationPort(pricing.queries.validatePriceLines),
    promotion: new RealPromotionValidationPort(coupons.queries.lookupCouponByCode, promotions.queries.evaluatePromotion),
    tax: new RealTaxCalculationPort(finance.queries.calculateTax),
    shipping: new RealShippingCalculationPort(finance.queries.quoteShippingRates),
  });
  const payments = wirePayments(base);
  const notifications = wireNotifications(base);
  const orders = wireOrders({
    ...base,
    notifications: new RealOrdersNotificationPort(notifications.activities.createNotification),
  });

  return { catalog, promotions, coupons, pricing, inventory, finance, checkout, payments, notifications, orders };
}

function buildRuntimeActivities(
  ctx: ReturnType<typeof wirePurchaseSagaContexts>,
): RuntimePurchaseSagaActivities {
  return new RuntimePurchaseSagaActivities({
    checkout: ctx.checkout.activities,
    catalog: ctx.catalog.queries,
    inventory: { ...ctx.inventory.activities, checkAvailability: ctx.inventory.queries.checkAvailability },
    payments: ctx.payments.activities,
    orders: ctx.orders.activities,
    notifications: ctx.notifications.activities,
  });
}

/** Composes the real `PurchaseSagaActivities` implementation for the Temporal worker adapter. */
export function buildPurchaseSagaActivities(core: RuntimeCore): RuntimePurchaseSagaActivities {
  return buildRuntimeActivities(wirePurchaseSagaContexts(core));
}

export interface PurchaseSagaTrigger {
  readonly activities: RuntimePurchaseSagaActivities;
  readonly capturePayment: CapturePayment;
}

/**
 * Composes the saga activities PLUS the real `CapturePayment` use case for the synchronous HTTP
 * trigger (`purchaseSagaRoutes`) — no live PSP webhook receiver exists in this environment (same
 * standing no-live-external-infra constraint as Temporal/Postgres/Kafka, see
 * [[lumo-payments-implementation]]'s DEFERRED note), so the trigger captures payment synchronously
 * within the request instead of awaiting an async webhook signal. Same real `CapturePayment` use
 * case either path would eventually call; only the signal source differs.
 */
export function buildPurchaseSagaTrigger(core: RuntimeCore): PurchaseSagaTrigger {
  const ctx = wirePurchaseSagaContexts(core);
  return { activities: buildRuntimeActivities(ctx), capturePayment: ctx.payments.activities.capturePayment };
}
