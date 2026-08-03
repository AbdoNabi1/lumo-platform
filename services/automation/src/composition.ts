import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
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
import { AdvanceWorkflow, CreateWorkflow, RunWorkflow, type AutomationDeps } from "./application/automation.use-cases";
import type { AutomationWorkflowRepository } from "./domain/automation-workflow-repository";
import { AutomationEventTranslator, AUTOMATION_PUBLISHED_EVENTS } from "./infrastructure/automation-event-translator";
import { InMemoryActionDispatcher, InMemoryProcessedTriggerStore } from "./infrastructure/in-memory-port-adapters";
import { InMemoryAutomationWorkflowRepository } from "./infrastructure/in-memory-automation-workflow-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaAutomationWorkflowRepository } from "./infrastructure/prisma-automation-workflow-repository";
import { AutomationController } from "./interfaces/automation.controller";

export interface AutomationWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredAutomation {
  readonly automation: AutomationController;
  readonly dispatcher: InMemoryActionDispatcher;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(workflows: AutomationWorkflowRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: AutomationWiringDeps, dispatcher: InMemoryActionDispatcher): AutomationController {
  const base: AutomationDeps = { workflows, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new AutomationController({
    createWorkflow: new CreateWorkflow(base),
    advanceWorkflow: new AdvanceWorkflow(base),
    runWorkflow: new RunWorkflow({ ...base, dispatcher, processedTriggers: new InMemoryProcessedTriggerStore() }),
  });
}

/** Composition root for the Automation context. Prisma slice when `prisma` is present; else in-memory. */
export function wireAutomation(deps: AutomationWiringDeps): WiredAutomation {
  const dispatcher = new InMemoryActionDispatcher();
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireAutomation: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new AutomationEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "automation" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const workflows = new PrismaAutomationWorkflowRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { automation: buildController(workflows, new PrismaUnitOfWork(deps.prisma), deps, dispatcher), dispatcher, drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new AutomationEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "automation" });
  const context = rootEventContext(deps.idGenerator);
  const workflows = new InMemoryAutomationWorkflowRepository({ outbox: outboxWriter, context });
  const controller = buildController(workflows, new InMemoryUnitOfWork(), deps, dispatcher);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of AUTOMATION_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { automation: controller, dispatcher, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}
