import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import type { IntegrationEvent } from "@platform/domain-events";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireNotifications } from "@platform/notifications";
import { wireOrders } from "@platform/orders";
import { ShipmentShippedConsumer, type ShipmentCarrierAcceptedPayload } from "./shipment-shipped.consumer";

function sequentialIds(): IdGenerator {
  let n = 0;
  return { generate: () => `id-${(n += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-07-26T00:00:00.000Z") };

function silentLogger() {
  const log = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    child: () => log,
  };
  return log;
}

function wire() {
  const base = { serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock };
  const orders = wireOrders(base);
  const notifications = wireNotifications(base);
  const consumer = new ShipmentShippedConsumer({
    createNotification: notifications.activities.createNotification,
    getOrder: orders.queries.getOrder,
    logger: silentLogger(),
  });
  return { orders, notifications, consumer };
}

function carrierAcceptedEvent(payload: ShipmentCarrierAcceptedPayload): IntegrationEvent<ShipmentCarrierAcceptedPayload> {
  return {
    messageId: "msg-1",
    type: "shipping.carrier.accepted",
    eventVersion: 1,
    aggregateId: payload.shipmentId,
    aggregateType: "shipment",
    occurredAt: "2026-07-26T00:00:00.000Z",
    correlationId: "corr-1",
    causationId: "cause-1",
    payload,
    metadata: {},
  };
}

describe("ShipmentShippedConsumer (Customer Purchase Flow, Shipping→Notifications leg)", () => {
  it("resolves customerRef via Orders and sends a shipped notification", async () => {
    const { orders, notifications, consumer } = wire();
    const placed = await orders.orders.place({
      customerRef: "customer-1",
      currency: "USD",
      items: [{ productId: "p-1", name: "Toy Wagon", unitPriceAmountMinor: 1999, quantity: 1 }],
      shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
    });
    const orderId = (placed.body as { orderId: string }).orderId;

    await consumer.handle(carrierAcceptedEvent({ shipmentId: "ship-1", orderRef: orderId, trackingNumber: "TRK1" }));
    await notifications.drainOutbox();

    expect(notifications.deliveredEventTypes.length).toBeGreaterThan(0);
  });

  it("throws for a shipment referencing an unknown order (retryable cross-context race)", async () => {
    const { consumer } = wire();
    await expect(
      consumer.handle(carrierAcceptedEvent({ shipmentId: "ship-2", orderRef: "missing-order" })),
    ).rejects.toBeTruthy();
  });
});
