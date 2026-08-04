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
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import type { EventSerializer } from "@platform/domain-events";
import { HealthRegistry } from "@platform/health";
import { CryptoIdGenerator } from "@platform/id";
import {
  createKafkaClient,
  DeadLetterPublisher,
  KafkaConsumerRuntime,
  KafkaMessageProducer,
  type Kafka,
} from "@platform/kafka";
import { OutboxWriter, rootEventContext } from "@platform/messaging";
import {
  MarkOrderPaid,
  OrderEventTranslator,
  PaymentCapturedConsumer,
  PrismaOrderRepository,
  type PaymentCapturedPayload,
  type PaymentVerificationPort,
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
import type { RuntimeConfig } from "./config";
import { RuntimeMetrics } from "./metrics";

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
  /**
   * Process-wide metrics registry (F5 / G-19). ONE instance per process, shared by every consumption
   * point: the Kafka consumer runtime (`MessagingMetrics`), the HTTP transport (`HttpMetricsSink`),
   * and the readiness reports that drive `runtime_ready`/`runtime_dependency_up`. Held here rather
   * than constructed per-entrypoint so a single `/metrics` exposition covers the whole process.
   */
  readonly metrics: RuntimeMetrics;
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
  const serializer: EventSerializer = new InMemoryEventSerializer();

  if (config.AUTH_JWKS_URL === undefined || config.AUTH_ISSUER_URL === undefined) {
    throw new Error(
      "Runtime composition requires AUTH_ISSUER_URL + AUTH_JWKS_URL — there is no fake identity provider (D-048).",
    );
  }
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
  } else if (config.APP_ENV === "local") {
    // Local-only escape hatch; anything else without Keto fails CLOSED at startup.
    accessControl = { authorize: async () => true };
    logger.warn("authorization is permissive: KETO_READ_URL unset and APP_ENV=local");
  } else {
    throw new Error(
      "KETO_READ_URL is required outside APP_ENV=local (authorization fails closed).",
    );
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
    metrics: new RuntimeMetrics(),
  };
}

/**
 * Real `PaymentVerificationPort` (Sprint A1 Task 5, G-39-adjacent): checks the `payment_intents`
 * table directly — the same schema/read-model `PrismaPaymentIntentRepository` writes to (reused,
 * not duplicated) — for a `captured` intent matching both the caller-supplied id and order.
 * Read-only, tenant-scoped; never imports `@platform/payments` (Orders/Payments stay decoupled at
 * the code level, same convention as every other cross-context port in this codebase).
 */
export class PrismaPaymentVerificationAdapter implements PaymentVerificationPort {
  private readonly prisma: RuntimeCore["prisma"];
  private readonly tenantId: string;

  constructor(prisma: RuntimeCore["prisma"], tenantId: string) {
    this.prisma = prisma;
    this.tenantId = tenantId;
  }

  async hasCapturedPayment(orderId: string, paymentRef: string): Promise<boolean> {
    const row = await this.prisma.paymentIntent.findFirst({
      where: { id: paymentRef, orderRef: orderId, tenantId: this.tenantId, status: "captured" },
      select: { id: true },
    });
    return row !== null;
  }
}

/**
 * Production Orders slice for the worker: Prisma repository + tx-scoped outbox (ADR-0003) +
 * `MarkOrderPaid` use case + the payments-captured consumer — activities/consumers call the
 * APPLICATION layer only. Tenant scope per ADR-0008: single-tenant deployments pin the
 * configured tenant; multi-tenant consumer sharding is the Tenancy-context follow-up (G-23).
 */
export function buildPaymentCapturedRuntime(
  core: RuntimeCore,
): KafkaConsumerRuntime<PaymentCapturedPayload> {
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
  return new KafkaConsumerRuntime({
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
    // F5: without this the runtime silently defaults to `noopMetrics`, so every
    // `messaging_messages_*_total` series the SLO/alert rules query stays absent.
    metrics: core.metrics,
  });
}
