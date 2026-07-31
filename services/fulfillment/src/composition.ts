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
import { CreateFulfillment } from "./application/create-fulfillment.use-case";
import { CreateShipment } from "./application/create-shipment.use-case";
import { AdvanceFulfillment } from "./application/fulfillment-lifecycle.use-cases";
import { RecordCarrierWebhook } from "./application/record-carrier-webhook.use-case";
import { RequestReservation } from "./application/request-reservation.use-case";
import { InMemoryFulfillmentOrderRepository } from "./infrastructure/in-memory-fulfillment-order-repository";
import {
  InMemoryInventoryAdapter,
  InMemoryNotificationAdapter,
  InMemoryOrdersAdapter,
  InMemoryProcessedCarrierWebhookStore,
  InMemoryShippingProvider,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  FULFILLMENT_PUBLISHED_EVENTS,
  FulfillmentEventTranslator,
} from "./infrastructure/fulfillment-event-translator";
import { FulfillmentController } from "./interfaces/fulfillment.controller";

export interface FulfillmentWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredFulfillment {
  readonly fulfillment: FulfillmentController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/**
 * Composition root for the Fulfillment context — wires the slice with in-memory adapters,
 * including an offline `ShippingProviderPort` stub and the 3 reference-only outbound ports
 * (production swaps these for the real per-tenant carrier adapters + context adapters).
 */
export function wireFulfillment(deps: FulfillmentWiringDeps): WiredFulfillment {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new FulfillmentEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "fulfillment",
  });
  const context = rootEventContext(deps.idGenerator);

  const fulfillmentOrders = new InMemoryFulfillmentOrderRepository({
    outbox: outboxWriter,
    context,
  });
  const unitOfWork = new InMemoryUnitOfWork();

  const ordersPort = new InMemoryOrdersAdapter();
  const inventoryPort = new InMemoryInventoryAdapter();
  const shippingProvider = new InMemoryShippingProvider();
  const notifications = new InMemoryNotificationAdapter();
  const processedCarrierWebhooks = new InMemoryProcessedCarrierWebhookStore();

  const lifecycleDeps = {
    fulfillmentOrders,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
    ordersPort,
    notifications,
  };

  const controller = new FulfillmentController({
    createFulfillment: new CreateFulfillment({
      fulfillmentOrders,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    advanceFulfillment: new AdvanceFulfillment(lifecycleDeps),
    requestReservation: new RequestReservation({ ...lifecycleDeps, inventoryPort }),
    createShipment: new CreateShipment({ ...lifecycleDeps, shippingProvider }),
    recordCarrierWebhook: new RecordCarrierWebhook({
      fulfillmentOrders,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
      processedCarrierWebhooks,
    }),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of FULFILLMENT_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    fulfillment: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
