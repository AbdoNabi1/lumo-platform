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
import { CreateShipment } from "./application/create-shipment.use-case";
import { RecordCarrierWebhook } from "./application/record-carrier-webhook.use-case";
import {
  AdvanceShipment,
  CreateLabel,
  RetryShipment,
  UpdateTracking,
  VoidLabel,
  type LifecycleDeps,
} from "./application/shipment-lifecycle.use-cases";
import type { ShipmentRepository } from "./domain/shipment-repository";
import {
  InMemoryCarrierProviderPort,
  InMemoryFulfillmentPort,
  InMemoryNotificationPort,
  InMemoryProcessedCarrierWebhookStore,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryShipmentRepository } from "./infrastructure/in-memory-shipment-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaShipmentRepository } from "./infrastructure/prisma-shipment-repository";
import { ShippingEventTranslator, SHIPPING_PUBLISHED_EVENTS } from "./infrastructure/shipping-event-translator";
import { ShippingController } from "./interfaces/shipping.controller";

export interface ShippingWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredShipping {
  readonly shipping: ShippingController;
  /** Typed use cases meant for another context's Real* cross-context adapter to call directly (not
   *  HTTP-shaped) — e.g. Fulfillment's `ShippingProviderPort` real implementation. */
  readonly activities: { readonly createShipment: CreateShipment };
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Builds the controller + the raw `CreateShipment` use case from a repository + unit of work + outbound port stubs. */
function buildController(
  shipments: ShipmentRepository,
  unitOfWork: TransactionalUnitOfWork<unknown>,
  deps: ShippingWiringDeps,
): { readonly controller: ShippingController; readonly createShipment: CreateShipment } {
  const base: LifecycleDeps = {
    shipments,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
    fulfillment: new InMemoryFulfillmentPort(),
    notifications: new InMemoryNotificationPort(),
  };
  const carrier = new InMemoryCarrierProviderPort(deps.idGenerator);
  const createShipment = new CreateShipment({ shipments, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock, notifications: base.notifications });
  const controller = new ShippingController({
    createShipment,
    advanceShipment: new AdvanceShipment(base),
    createLabel: new CreateLabel({ ...base, carrier }),
    voidLabel: new VoidLabel({ ...base, carrier }),
    updateTracking: new UpdateTracking(base),
    retryShipment: new RetryShipment(base),
    recordCarrierWebhook: new RecordCarrierWebhook({ shipments, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock, processedWebhooks: new InMemoryProcessedCarrierWebhookStore() }),
  });
  return { controller, createShipment };
}

/** Composition root for the Shipping context. Prisma slice when `prisma` is present; else in-memory. */
export function wireShipping(deps: ShippingWiringDeps): WiredShipping {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) {
      throw new Error("wireShipping: tenantId is required when prisma is provided (ADR-0008).");
    }
    const outbox = new OutboxWriter({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new ShippingEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "shipping",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const shipments = new PrismaShipmentRepository({ prisma: deps.prisma, outbox, context, tenantId });
    const built = buildController(shipments, new PrismaUnitOfWork(deps.prisma), deps);
    return {
      shipping: built.controller,
      activities: { createShipment: built.createShipment },
      drainOutbox: async () => 0,
      deliveredEventTypes: [],
    };
  }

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
  const built = buildController(shipments, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of SHIPPING_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);

  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return {
    shipping: built.controller,
    activities: { createShipment: built.createShipment },
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
