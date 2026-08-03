import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
import type { FeatureFlags } from "@platform/feature-flags";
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
import { AddRule, AdvanceFlag, CreateFlag, EvaluateFlag, ListFeatureFlags, SetEnvironment, type FeatureFlagDeps } from "./application/feature-flag.use-cases";
import type { FeatureFlagRepository } from "./domain/feature-flag-repository";
import { AggregateFeatureFlags } from "./infrastructure/aggregate-feature-flags";
import { FeatureFlagsEventTranslator, FEATURE_FLAGS_PUBLISHED_EVENTS } from "./infrastructure/feature-flags-event-translator";
import { InMemoryFeatureFlagRepository } from "./infrastructure/in-memory-feature-flag-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaFeatureFlagRepository } from "./infrastructure/prisma-feature-flag-repository";
import { FeatureFlagsController } from "./interfaces/feature-flags.controller";

export interface FeatureFlagsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** The environment `isEnabled` evaluates against (for the `@platform/feature-flags` adapter). Defaults to APP_ENV-like "production". */
  readonly environment?: string;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredFeatureFlags {
  readonly featureFlags: FeatureFlagsController;
  /** The production `FeatureFlags` adapter implementing the `@platform/feature-flags` contract (source of truth). */
  readonly evaluator: FeatureFlags;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(flags: FeatureFlagRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: FeatureFlagsWiringDeps): FeatureFlagsController {
  const base: FeatureFlagDeps = { flags, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new FeatureFlagsController({
    createFlag: new CreateFlag(base),
    setEnvironment: new SetEnvironment(base),
    addRule: new AddRule(base),
    advanceFlag: new AdvanceFlag(base),
    evaluateFlag: new EvaluateFlag(base),
    listFeatureFlags: new ListFeatureFlags(base),
  });
}

/** Composition root for the Feature Flags context. Prisma slice when `prisma` is present; else in-memory. */
export function wireFeatureFlags(deps: FeatureFlagsWiringDeps): WiredFeatureFlags {
  const environment = deps.environment ?? "production";
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireFeatureFlags: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new FeatureFlagsEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "feature-flags" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const flags = new PrismaFeatureFlagRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { featureFlags: buildController(flags, new PrismaUnitOfWork(deps.prisma), deps), evaluator: new AggregateFeatureFlags(flags, environment), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new FeatureFlagsEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "feature-flags" });
  const context = rootEventContext(deps.idGenerator);
  const flags = new InMemoryFeatureFlagRepository({ outbox: outboxWriter, context });
  const controller = buildController(flags, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of FEATURE_FLAGS_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { featureFlags: controller, evaluator: new AggregateFeatureFlags(flags, environment), drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}
