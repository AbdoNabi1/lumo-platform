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
  AdvanceExperiment,
  CreateExperiment,
  DeclareWinner,
  RecordExperimentResult,
} from "./application/experiment.use-cases";
import { InMemoryExperimentRepository } from "./infrastructure/in-memory-experiment-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  EXPERIMENTATION_PUBLISHED_EVENTS,
  ExperimentationEventTranslator,
} from "./infrastructure/experimentation-event-translator";
import { ExperimentationController } from "./interfaces/experimentation.controller";

export interface ExperimentationWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredExperimentation {
  readonly experimentation: ExperimentationController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Experimentation context — wires the slice with in-memory adapters. */
export function wireExperimentation(deps: ExperimentationWiringDeps): WiredExperimentation {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new ExperimentationEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "experiment",
  });
  const context = rootEventContext(deps.idGenerator);

  const experiments = new InMemoryExperimentRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();

  const experimentDeps = {
    experiments,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };

  const controller = new ExperimentationController({
    createExperiment: new CreateExperiment(experimentDeps),
    advanceExperiment: new AdvanceExperiment(experimentDeps),
    recordResult: new RecordExperimentResult(experimentDeps),
    declareWinner: new DeclareWinner(experimentDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of EXPERIMENTATION_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    experimentation: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
