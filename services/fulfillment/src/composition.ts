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
import { CreateFulfillment } from "./application/create-fulfillment.use-case";
import {
  AdvanceFulfillment,
  CreateShipment,
  RequestReservation,
  type LifecycleDeps,
} from "./application/fulfillment-lifecycle.use-cases";
import type { ShippingProviderPort } from "./application/ports";
import { RecordCarrierWebhook } from "./application/record-carrier-webhook.use-case";
import type { FulfillmentOrderRepository } from "./domain/fulfillment-order-repository";
import {
  FulfillmentEventTranslator,
  FULFILLMENT_PUBLISHED_EVENTS,
} from "./infrastructure/fulfillment-event-translator";
import { InMemoryFulfillmentOrderRepository } from "./infrastructure/in-memory-fulfillment-order-repository";
import {
  InMemoryInventoryPort,
  InMemoryNotificationPort,
  InMemoryOrdersPort,
  InMemoryProcessedCarrierWebhookStore,
  InMemoryShippingProviderPort,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaFulfillmentOrderRepository } from "./infrastructure/prisma-fulfillment-order-repository";
import { FulfillmentController } from "./interfaces/fulfillment.controller";

export interface FulfillmentWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
  /**
   * The real cross-context adapter to Shipping (Integration Sprint architecture correction,
   * 2026-07-26 — Shipping owns all carrier integration; Fulfillment only requests a shipment).
   * Defaults to the in-memory stub so every existing caller keeps working unchanged (additive).
   */
  readonly shipping?: ShippingProviderPort;
}

export interface WiredFulfillment {
  readonly fulfillment: FulfillmentController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Builds the controller from a repository + unit of work + outbound port stubs. */
function buildController(
  fulfillments: FulfillmentOrderRepository,
  unitOfWork: TransactionalUnitOfWork<unknown>,
  deps: FulfillmentWiringDeps,
): FulfillmentController {
  const base: LifecycleDeps = {
    fulfillments,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
    orders: new InMemoryOrdersPort(),
    notifications: new InMemoryNotificationPort(),
  };
  return new FulfillmentController({
    createFulfillment: new CreateFulfillment({
      fulfillments,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
      notifications: base.notifications,
    }),
    advanceFulfillment: new AdvanceFulfillment(base),
    requestReservation: new RequestReservation({ ...base, inventory: new InMemoryInventoryPort() }),
    createShipment: new CreateShipment({
      ...base,
      shipping: deps.shipping ?? new InMemoryShippingProviderPort(deps.idGenerator),
    }),
    recordCarrierWebhook: new RecordCarrierWebhook({
      fulfillments,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
      processedWebhooks: new InMemoryProcessedCarrierWebhookStore(),
    }),
  });
}

/** Composition root for the Fulfillment context. Prisma slice when `prisma` is present; else in-memory. */
export function wireFulfillment(deps: FulfillmentWiringDeps): WiredFulfillment {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) {
      throw new Error("wireFulfillment: tenantId is required when prisma is provided (ADR-0008).");
    }
    const outbox = new OutboxWriter({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new FulfillmentEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "fulfillment",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const fulfillments = new PrismaFulfillmentOrderRepository({
      prisma: deps.prisma,
      outbox,
      context,
      tenantId,
    });
    return {
      fulfillment: buildController(fulfillments, new PrismaUnitOfWork(deps.prisma), deps),
      drainOutbox: async () => 0,
      deliveredEventTypes: [],
    };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new FulfillmentEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "fulfillment",
  });
  const context = rootEventContext(deps.idGenerator);
  const fulfillments = new InMemoryFulfillmentOrderRepository({ outbox: outboxWriter, context });
  const controller = buildController(fulfillments, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of FULFILLMENT_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);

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
