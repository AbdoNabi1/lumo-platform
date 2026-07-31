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
  AdvanceWorkflow,
  CreateWorkflow,
  RetryExecution,
  TriggerWorkflow,
} from "./application/automation.use-cases";
import type { ActionDispatcherPort } from "./application/ports";
import {
  AUTOMATION_PUBLISHED_EVENTS,
  AutomationEventTranslator,
} from "./infrastructure/automation-event-translator";
import { InMemoryAutomationWorkflowRepository } from "./infrastructure/in-memory-automation-workflow-repository";
import {
  InMemoryActionDispatcher,
  InMemoryProcessedTriggerStore,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { AutomationController } from "./interfaces/automation.controller";

export interface AutomationWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Defaults to the in-memory stub until a real cross-context dispatcher is wired (deferred, G-39). */
  readonly dispatcher?: ActionDispatcherPort;
}

export interface WiredAutomation {
  readonly automation: AutomationController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Automation context — wires the slice with in-memory adapters. */
export function wireAutomation(deps: AutomationWiringDeps): WiredAutomation {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new AutomationEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "automation",
  });
  const context = rootEventContext(deps.idGenerator);

  const workflows = new InMemoryAutomationWorkflowRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const dispatcher = deps.dispatcher ?? new InMemoryActionDispatcher();
  const processedTriggers = new InMemoryProcessedTriggerStore();

  const workflowDeps = { workflows, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };

  const controller = new AutomationController({
    createWorkflow: new CreateWorkflow(workflowDeps),
    advanceWorkflow: new AdvanceWorkflow(workflowDeps),
    triggerWorkflow: new TriggerWorkflow({ ...workflowDeps, dispatcher, processedTriggers }),
    retryExecution: new RetryExecution(workflowDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of AUTOMATION_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    automation: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
