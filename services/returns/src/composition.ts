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
import { CreateReturnRequest } from "./application/create-return-request.use-case";
import {
  AcceptItems,
  AdvanceReturn,
  DecideApproval,
  DecideResolution,
  GenerateRma,
  InspectItems,
  ReceivePackage,
  type LifecycleDeps,
} from "./application/return-lifecycle.use-cases";
import type { ReturnRequestRepository } from "./domain/return-request-repository";
import {
  InMemoryInventoryPort,
  InMemoryNotificationPort,
  InMemoryOrdersPort,
  InMemoryPaymentsPort,
  InMemoryProcessedWarehouseCallbackStore,
  InMemoryShippingPort,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryReturnRequestRepository } from "./infrastructure/in-memory-return-request-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaReturnRequestRepository } from "./infrastructure/prisma-return-request-repository";
import { ReturnsEventTranslator, RETURNS_PUBLISHED_EVENTS } from "./infrastructure/returns-event-translator";
import { ReturnsController } from "./interfaces/returns.controller";

export interface ReturnsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredReturns {
  readonly returns: ReturnsController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Builds the controller from a repository + unit of work + outbound port stubs. */
function buildController(
  returns: ReturnRequestRepository,
  unitOfWork: TransactionalUnitOfWork<unknown>,
  deps: ReturnsWiringDeps,
): ReturnsController {
  const base: LifecycleDeps = {
    returns,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
    orders: new InMemoryOrdersPort(),
    notifications: new InMemoryNotificationPort(),
  };
  return new ReturnsController({
    createReturnRequest: new CreateReturnRequest({ returns, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock, notifications: base.notifications }),
    decideApproval: new DecideApproval(base),
    generateRma: new GenerateRma(base),
    receivePackage: new ReceivePackage({ ...base, shipping: new InMemoryShippingPort(), processedCallbacks: new InMemoryProcessedWarehouseCallbackStore() }),
    inspectItems: new InspectItems(base),
    acceptItems: new AcceptItems({ ...base, inventory: new InMemoryInventoryPort() }),
    advanceReturn: new AdvanceReturn(base),
    decideResolution: new DecideResolution({ ...base, payments: new InMemoryPaymentsPort() }),
  });
}

/** Composition root for the Returns context. Prisma slice when `prisma` is present; else in-memory. */
export function wireReturns(deps: ReturnsWiringDeps): WiredReturns {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) {
      throw new Error("wireReturns: tenantId is required when prisma is provided (ADR-0008).");
    }
    const outbox = new OutboxWriter({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new ReturnsEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "returns",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const returns = new PrismaReturnRequestRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { returns: buildController(returns, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new ReturnsEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "returns",
  });
  const context = rootEventContext(deps.idGenerator);
  const returns = new InMemoryReturnRequestRepository({ outbox: outboxWriter, context });
  const controller = buildController(returns, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of RETURNS_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);

  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { returns: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}
