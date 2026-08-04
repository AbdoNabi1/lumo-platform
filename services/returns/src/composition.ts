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
import { CreateReturnRequest } from "./application/create-return-request.use-case";
import {
  AcceptItems,
  AdvanceReturn,
  DecideApproval,
  DecideResolution,
  GenerateRma,
  InspectItems,
  ReceivePackage,
} from "./application/return-lifecycle.use-cases";
import type { ReturnRequestRepository } from "./domain/return-request-repository";
import { InMemoryReturnRequestRepository } from "./infrastructure/in-memory-return-request-repository";
import {
  InMemoryInventoryAdapter,
  InMemoryNotificationAdapter,
  InMemoryOrdersAdapter,
  InMemoryPaymentsAdapter,
  InMemoryProcessedWarehouseCallbackStore,
  InMemoryShippingAdapter,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaReturnRequestRepository } from "./infrastructure/prisma-return-request-repository";
import {
  RETURNS_PUBLISHED_EVENTS,
  ReturnsEventTranslator,
} from "./infrastructure/returns-event-translator";
import { ReturnsController } from "./interfaces/returns.controller";

export interface ReturnsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /**
   * Production persistence (G-39/C-01). Present ⇒ `PrismaReturnRequestRepository` +
   * `PrismaUnitOfWork` (same `prisma?`/`tenantId?`-presence convention as `wireOrders`/
   * `wireFulfillment`); absent ⇒ in-memory, unchanged. The 4 reference-only outbound ports stay
   * in-memory in both branches — out of scope for C-01.
   */
  readonly prisma?: Database;
  /** Required alongside `prisma` (ADR-0008) — every Returns table is tenant-scoped. */
  readonly tenantId?: string;
}

export interface WiredReturns {
  readonly returns: ReturnsController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Builds the `ReturnsController` from an already-wired repo + unit of work — shared by both branches so the use-case wiring is written exactly once. */
function buildController(
  returns: ReturnRequestRepository,
  unitOfWork: TransactionalUnitOfWork<unknown>,
  deps: ReturnsWiringDeps,
): ReturnsController {
  const ordersPort = new InMemoryOrdersAdapter();
  const notifications = new InMemoryNotificationAdapter();
  const paymentsPort = new InMemoryPaymentsAdapter();
  const inventoryPort = new InMemoryInventoryAdapter();
  const shippingPort = new InMemoryShippingAdapter();
  const processedWarehouseCallbacks = new InMemoryProcessedWarehouseCallbackStore();

  const lifecycleDeps = {
    returns,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
    ordersPort,
    notifications,
  };

  return new ReturnsController({
    createReturnRequest: new CreateReturnRequest({
      returns,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    decideApproval: new DecideApproval(lifecycleDeps),
    generateRma: new GenerateRma(lifecycleDeps),
    receivePackage: new ReceivePackage({
      ...lifecycleDeps,
      shippingPort,
      processedWarehouseCallbacks,
    }),
    inspectItems: new InspectItems(lifecycleDeps),
    acceptItems: new AcceptItems({ ...lifecycleDeps, inventoryPort }),
    advanceReturn: new AdvanceReturn(lifecycleDeps),
    decideResolution: new DecideResolution({ ...lifecycleDeps, paymentsPort }),
  });
}

/**
 * Composition root for the Returns context. Prisma slice (`PrismaReturnRequestRepository` +
 * `PrismaUnitOfWork`) when `prisma` is present; else in-memory, including the 4 reference-only
 * outbound ports (production swaps these for the real Orders/Payments/Inventory/Shipping adapters
 * at the composition root — untouched by this change).
 */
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
    const returns = new PrismaReturnRequestRepository({
      prisma: deps.prisma,
      tenantId,
      outbox,
      context,
    });
    const unitOfWork = new PrismaUnitOfWork(deps.prisma);

    return {
      returns: buildController(returns, unitOfWork, deps),
      drainOutbox: async () => 0,
      deliveredEventTypes: [],
    };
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
  const unitOfWork = new InMemoryUnitOfWork();
  const controller = buildController(returns, unitOfWork, deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of RETURNS_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    returns: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
