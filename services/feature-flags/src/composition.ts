import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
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
import {
  AddFeatureRule,
  AdvanceFlag,
  CreateFeatureFlag,
  SetEnvironmentOverride,
  SetRolloutPercentage,
} from "./application/feature-flag.use-cases";
import { AggregateFeatureFlags } from "./infrastructure/aggregate-feature-flags";
import {
  FEATURE_FLAGS_PUBLISHED_EVENTS,
  FeatureFlagsEventTranslator,
} from "./infrastructure/feature-flags-event-translator";
import { InMemoryFeatureFlagRepository } from "./infrastructure/in-memory-feature-flag-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { FeatureFlagsController } from "./interfaces/feature-flags.controller";

export interface FeatureFlagsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredFeatureFlags {
  readonly featureFlags: FeatureFlagsController;
  /** The production `FeatureFlags` contract implementation (`@platform/feature-flags`) — this is what other contexts should be wired against. */
  readonly evaluator: FeatureFlags;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Feature Flags context — wires the slice with in-memory adapters. */
export function wireFeatureFlags(deps: FeatureFlagsWiringDeps): WiredFeatureFlags {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new FeatureFlagsEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "feature_flags",
  });
  const context = rootEventContext(deps.idGenerator);

  const flags = new InMemoryFeatureFlagRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();

  const flagDeps = { flags, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };

  const controller = new FeatureFlagsController({
    createFlag: new CreateFeatureFlag(flagDeps),
    advanceFlag: new AdvanceFlag(flagDeps),
    setRolloutPercentage: new SetRolloutPercentage(flagDeps),
    addRule: new AddFeatureRule(flagDeps),
    setEnvironmentOverride: new SetEnvironmentOverride(flagDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of FEATURE_FLAGS_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    featureFlags: controller,
    evaluator: new AggregateFeatureFlags({ flags }),
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
