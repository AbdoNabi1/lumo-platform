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
import {
  RETURNS_PUBLISHED_EVENTS,
  ReturnsEventTranslator,
} from "./infrastructure/returns-event-translator";
import { ReturnsController } from "./interfaces/returns.controller";

export interface ReturnsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredReturns {
  readonly returns: ReturnsController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/**
 * Composition root for the Returns context — wires the slice with in-memory adapters and the 4
 * reference-only outbound ports (production swaps these for the real Orders/Payments/Inventory/
 * Shipping adapters at the composition root).
 */
export function wireReturns(deps: ReturnsWiringDeps): WiredReturns {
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

  const controller = new ReturnsController({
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
