import type { Clock, IdGenerator } from "@platform/contracts";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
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
import type { TransactionalUnitOfWork } from "@platform/repository";
import { AdvanceComponent, DefineComponent, ReviseComponent, type ComponentsDeps } from "./application/components.use-cases";
import type { ComponentDefinitionRepository } from "./domain/repositories";
import { ComponentsEventTranslator, COMPONENTS_PUBLISHED_EVENTS } from "./infrastructure/components-event-translator";
import { InMemoryComponentDefinitionRepository } from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaComponentDefinitionRepository } from "./infrastructure/prisma-repositories";
import { ComponentsController } from "./interfaces/components.controller";

export interface ComponentsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredComponents {
  readonly components: ComponentsController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(definitions: ComponentDefinitionRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: ComponentsWiringDeps): ComponentsController {
  const base: ComponentsDeps = { definitions, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new ComponentsController({
    defineComponent: new DefineComponent(base),
    reviseComponent: new ReviseComponent(base),
    advanceComponent: new AdvanceComponent(base),
  });
}

/** Composition root for the Component Library. Prisma slice when `prisma` is present; else in-memory. */
export function wireComponents(deps: ComponentsWiringDeps): WiredComponents {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireComponents: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new ComponentsEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "components" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const definitions = new PrismaComponentDefinitionRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { components: buildController(definitions, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new ComponentsEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "components" });
  const context = rootEventContext(deps.idGenerator);
  const definitions = new InMemoryComponentDefinitionRepository({ outbox: outboxWriter, context });
  const controller = buildController(definitions, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of COMPONENTS_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { components: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}
