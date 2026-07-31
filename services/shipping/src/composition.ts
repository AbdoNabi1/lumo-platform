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
import { CreateShipment } from "./application/create-shipment.use-case";
import { RecordCarrierWebhook } from "./application/record-carrier-webhook.use-case";
import {
  AdvanceShipment,
  CreateLabel,
  RetryShipment,
  UpdateTracking,
  VoidLabel,
} from "./application/shipment-lifecycle.use-cases";
import { InMemoryShipmentRepository } from "./infrastructure/in-memory-shipment-repository";
import {
  InMemoryCarrierProvider,
  InMemoryFulfillmentAdapter,
  InMemoryNotificationAdapter,
  InMemoryProcessedCarrierWebhookStore,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  SHIPPING_PUBLISHED_EVENTS,
  ShippingEventTranslator,
} from "./infrastructure/shipping-event-translator";
import { ShippingController } from "./interfaces/shipping.controller";

export interface ShippingWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredShipping {
  readonly shipping: ShippingController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/**
 * Composition root for the Shipping context — wires the slice with in-memory adapters, including
 * an offline `CarrierProviderPort` stub and the 2 reference-only outbound ports (production swaps
 * these for the real per-tenant carrier adapters + context adapters).
 */
export function wireShipping(deps: ShippingWiringDeps): WiredShipping {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new ShippingEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "shipping",
  });
  const context = rootEventContext(deps.idGenerator);

  const shipments = new InMemoryShipmentRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();

  const fulfillmentPort = new InMemoryFulfillmentAdapter();
  const carrierProvider = new InMemoryCarrierProvider();
  const notifications = new InMemoryNotificationAdapter();
  const processedCarrierWebhooks = new InMemoryProcessedCarrierWebhookStore();

  const lifecycleDeps = {
    shipments,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
    fulfillmentPort,
    notifications,
  };

  const controller = new ShippingController({
    createShipment: new CreateShipment({
      shipments,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    advanceShipment: new AdvanceShipment(lifecycleDeps),
    createLabel: new CreateLabel({ ...lifecycleDeps, carrierProvider }),
    voidLabel: new VoidLabel({ ...lifecycleDeps, carrierProvider }),
    updateTracking: new UpdateTracking({ shipments, unitOfWork, clock: deps.clock }),
    retryShipment: new RetryShipment(lifecycleDeps),
    recordCarrierWebhook: new RecordCarrierWebhook({
      shipments,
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
  for (const eventType of SHIPPING_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    shipping: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
