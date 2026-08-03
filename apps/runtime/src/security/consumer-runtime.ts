import {
  DeadLetterPublisher,
  KafkaConsumerRuntime,
  type KafkaMessageProducer,
  type MessagingMetrics,
} from "@platform/kafka";
import { PrismaDeadLetterStore, PrismaProcessedEventStore } from "@platform/db";
import type { EventHandler } from "@platform/messaging";
import type { RuntimeCore } from "../composition";

/**
 * Builds a supervised {@link KafkaConsumerRuntime} with the platform's standard reliability envelope
 * (ADR-0005): tx-scoped Postgres **inbox idempotency** (`PrismaProcessedEventStore`), **retry topics** +
 * **dead-letter** (`DeadLetterPublisher` over `PrismaDeadLetterStore`), all keyed by `consumerGroup`. The
 * single place this plumbing is assembled for the Security runtime bindings — the H-2 identity consumer
 * fleet and the P2.0.2 principal-provisioning fleet share exactly one construction (no duplicate runtime).
 * The `producer` is shared so retries/DLQ publish through one connection the entrypoint disconnects on stop.
 */
export function buildProcessedConsumer<T>(
  core: RuntimeCore,
  handler: EventHandler<T>,
  consumerGroup: string,
  producer: KafkaMessageProducer,
  metrics?: MessagingMetrics,
): KafkaConsumerRuntime<T> {
  return new KafkaConsumerRuntime<T>({
    kafka: core.kafka,
    handler,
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
    ...(metrics !== undefined ? { metrics } : {}),
  });
}
