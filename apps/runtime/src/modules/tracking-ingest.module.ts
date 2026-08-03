import { ConsumerSupervisor, DeadLetterPublisher, KafkaConsumerRuntime, KafkaMessageProducer } from "@platform/kafka";
import { PrismaDeadLetterStore, PrismaProcessedEventStore } from "@platform/db";
import { createSecretProvider } from "@platform/secrets";

import type { ModuleContext, ModuleHandle, RuntimeModule } from "../module";
import type { RuntimeMetrics } from "../metrics";
import { loadTrackingRegistry, PrismaTrackingRegistryStore } from "../tracking/tracking-registry";
import {
  TrackingRegistryHandle,
  TrackingRegistryWatcher,
} from "../tracking/tracking-registry-handle";
import { DEFAULT_RULE_SET_KEY } from "../tracking/tracking-registry-seed";
import { RuntimeReplayTelemetry } from "../tracking/tracking-telemetry";
import { TrackingIngestHandler, type TrackingCapturedPayload } from "../tracking/tracking-ingest";
import { wireTrackingRuntime } from "../tracking/wire-tracking-runtime";

const CONSUMER_GROUP = "tracking.event-captured";

/**
 * How often the registry is checked for changes (M6.7).
 *
 * Thirty seconds is the bound on how long the runtime can keep forwarding to a destination an
 * operator has just retired. It is short enough that a mistaken configuration is corrected in
 * roughly the time it takes to notice it, and long enough that the poll — two indexed queries
 * against a table with tens of rows — is not worth measuring. The check is a fingerprint comparison;
 * a full reload only happens on the tick where something actually changed.
 */
const REGISTRY_REFRESH_INTERVAL_MS = 30_000;

/**
 * Tracking ingest as a runtime module (M6.6.1) — **the runtime activation**.
 *
 * `tracking.module.ts` verifies the engine's invariants but starts nothing; it is a boot gate, and
 * it deliberately stays that way. This module is what makes the engine execute: it loads the
 * production registry, wires the composition root, and subscribes the ingest handler to
 * `tracking.event.captured.v1` under the same `ConsumerSupervisor` the orders fleet uses. No new
 * event runtime, no second bus, no bespoke poller.
 *
 * ## Why the registry is loaded in `start` and not `validate`
 *
 * `validate` runs for every module before any module starts, and a failure there aborts the whole
 * boot. Reading rows from Postgres in that phase would make the entire platform's boot depend on
 * tracking's registry being seeded — a tracking misconfiguration would take down orders, payments
 * and checkout with it. Loading in `start` keeps the blast radius to this module, which is where
 * the fault actually is. What `validate` does check is the config that must exist for the load to
 * be meaningful at all.
 *
 * ## Failing closed on an empty registry
 *
 * `loadTrackingRegistry` throws when a tenant has no definitions, and that exception is allowed to
 * fail the module's start rather than being caught and logged. An ingest consumer running against
 * an empty registry captures every event, routes it nowhere, and reports perfect health — a
 * forwarding outage that looks exactly like a quiet day.
 */
export function trackingIngestModule(metrics: RuntimeMetrics): RuntimeModule {
  return {
    name: "tracking-ingest",
    version: "1.0.0",
    // Ordered after the engine's own boot verification: there is no point subscribing to a topic if
    // the invariants that make recording deterministic have not been asserted.
    dependsOn: ["tracking"],
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("tracking-ingest requires DATABASE_URL for the registry and event records");
      }
      if (core.config.KAFKA_BROKERS.trim().length === 0) {
        throw new Error("tracking-ingest requires KAFKA_BROKERS — ingest arrives over the bus");
      }
      if (core.config.TENANT_DEFAULT_ID.trim().length === 0) {
        throw new Error(
          "tracking-ingest requires TENANT_DEFAULT_ID — the registry is tenant-scoped and a " +
            "default tenant must never be inferred",
        );
      }
    },
    async start({ core }: ModuleContext): Promise<ModuleHandle> {
      const tenantId = core.config.TENANT_DEFAULT_ID;
      const registryStore = new PrismaTrackingRegistryStore(core.prisma as never, core.idGenerator);
      const registry = new TrackingRegistryHandle(
        await loadTrackingRegistry(registryStore, tenantId),
        await registryStore.signal(tenantId),
      );

      const producer = new KafkaMessageProducer(core.kafka);
      const deadLetters = new PrismaDeadLetterStore(core.prisma, CONSUMER_GROUP, core.idGenerator);

      const tracking = wireTrackingRuntime({
        db: core.prisma,
        idGenerator: core.idGenerator,
        // Built here rather than added to `RuntimeCore`: tracking is the only consumer of a
        // `SecretProvider` in this process, and widening the shared core for one module would put a
        // secrets handle in reach of every other module that has no business holding one.
        secrets: createSecretProvider(),
        registry,
        ruleSetKey: DEFAULT_RULE_SET_KEY,
        clock: core.clock,
        processed: new PrismaProcessedEventStore(core.prisma, CONSUMER_GROUP),
        deadLetters,
        telemetry: new RuntimeReplayTelemetry(core.logger),
        logger: core.logger,
      });

      const handler = new TrackingIngestHandler({
        ingest: tracking.ingest,
        deadLetters,
        logger: core.logger,
        clock: core.clock,
      });

      const runtime = new KafkaConsumerRuntime<TrackingCapturedPayload>({
        kafka: core.kafka,
        handler,
        consumerGroup: CONSUMER_GROUP,
        serializer: core.serializer,
        processedEvents: new PrismaProcessedEventStore(core.prisma, CONSUMER_GROUP),
        deadLetters: new DeadLetterPublisher({
          publisher: producer,
          store: deadLetters,
          clock: core.clock,
        }),
        retryPublisher: producer,
        clock: core.clock,
        logger: core.logger,
        metrics,
      });

      const supervisor = new ConsumerSupervisor(core.kafka, core.logger);
      supervisor.register(runtime);
      core.health.register(supervisor.healthCheck());
      await supervisor.startAll();

      // Started after the consumer, so a reload can never race the initial load. The watcher only
      // ever replaces an already-valid snapshot; it is not part of getting the first one.
      const watcher = new TrackingRegistryWatcher({
        handle: registry,
        store: registryStore,
        tenantId,
        logger: core.logger,
        intervalMs: REGISTRY_REFRESH_INTERVAL_MS,
      });
      watcher.start();

      core.logger.info("tracking ingest started", {
        topic: runtime.topic,
        consumerGroup: CONSUMER_GROUP,
        destinations: registry.current().listActive().length,
        ruleSet: DEFAULT_RULE_SET_KEY,
        registryRefreshMs: REGISTRY_REFRESH_INTERVAL_MS,
      });

      return {
        stop: async () => {
          // Stopped first: a swap during shutdown would be pointless work against a consumer that
          // is about to stop reading anyway.
          watcher.stop();
          await supervisor.stopAll();
          await producer.disconnect();
        },
      };
    },
  };
}
