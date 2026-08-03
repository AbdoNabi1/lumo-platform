import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireFulfillment } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-07-12T00:00:00.000Z") };

function wire() {
  return wireFulfillment({
    serializer: new InMemoryEventSerializer(),
    idGenerator: sequentialIds(),
    clock,
  });
}

async function newFulfillmentId(app: ReturnType<typeof wire>): Promise<string> {
  const created = await app.fulfillment.create({
    orderRef: "order-1",
    items: [{ productRef: "p1", quantity: 2 }],
  });
  expect(created.status).toBe(201);
  return (created.body as { fulfillmentId: string }).fulfillmentId;
}

describe("fulfillment (end to end)", () => {
  it("creates, reserves, ships, delivers — with canonical events; rejects invalid transitions", async () => {
    const app = wire();
    const id = await newFulfillmentId(app);

    // Illegal jump (created → delivered) is rejected by the transition table (409).
    expect((await app.fulfillment.advance({ fulfillmentId: id, to: "delivered" })).status).toBe(
      409,
    );

    // Reserve via the Inventory port (stub confirms) → reservation_confirmed.
    const reserved = await app.fulfillment.reserve({ fulfillmentId: id });
    expect((reserved.body as { status: string }).status).toBe("reservation_confirmed");

    await app.fulfillment.advance({ fulfillmentId: id, to: "picking_started" });
    await app.fulfillment.advance({ fulfillmentId: id, to: "picking_completed" });
    await app.fulfillment.advance({ fulfillmentId: id, to: "packing_started" });
    await app.fulfillment.advance({ fulfillmentId: id, to: "packing_completed" });

    // Request the shipment via Shipping's port (Fulfillment never talks to a carrier — Shipping owns
    // that exclusively) → shipment_created, with only an opaque shipment reference recorded.
    const shipped = await app.fulfillment.createShipmentAction({
      fulfillmentId: id,
      destination: { country: "US", postalCode: "12345" },
      packages: [{ reference: "pkg-1", itemRefs: ["p1"], weightGrams: 500 }],
    });
    expect((shipped.body as { status: string }).status).toBe("shipment_created");

    await app.fulfillment.advance({ fulfillmentId: id, to: "shipment_dispatched" });
    await app.fulfillment.advance({ fulfillmentId: id, to: "out_for_delivery" });
    const delivered = await app.fulfillment.advance({ fulfillmentId: id, to: "delivered" });
    expect((delivered.body as { status: string }).status).toBe("delivered");

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining([
        "fulfillment.order.created",
        "fulfillment.order.reservation_confirmed",
        "fulfillment.order.shipment_created",
        "fulfillment.order.out_for_delivery",
        "fulfillment.order.delivered",
      ]),
    );
  });

  it("processes a carrier webhook once and dedupes replays (replay-safe)", async () => {
    const app = wire();
    const id = await newFulfillmentId(app);
    await app.fulfillment.reserve({ fulfillmentId: id });
    await app.fulfillment.advance({ fulfillmentId: id, to: "picking_started" });
    await app.fulfillment.advance({ fulfillmentId: id, to: "picking_completed" });
    await app.fulfillment.advance({ fulfillmentId: id, to: "packing_started" });
    await app.fulfillment.advance({ fulfillmentId: id, to: "packing_completed" });
    await app.fulfillment.createShipmentAction({
      fulfillmentId: id,
      destination: { country: "US", postalCode: "1" },
      packages: [{ reference: "pk", itemRefs: ["p1"] }],
    });
    await app.fulfillment.advance({ fulfillmentId: id, to: "shipment_dispatched" });

    const first = await app.fulfillment.webhook({
      fulfillmentId: id,
      carrier: "stub",
      webhookEventId: "evt_1",
      kind: "in_transit",
    });
    expect((first.body as { processed: boolean; status: string }).processed).toBe(true);
    expect((first.body as { status: string }).status).toBe("in_transit");

    const replay = await app.fulfillment.webhook({
      fulfillmentId: id,
      carrier: "stub",
      webhookEventId: "evt_1",
      kind: "in_transit",
    });
    expect((replay.body as { processed: boolean }).processed).toBe(false);
  });

  it("returns 404 for an unknown fulfillment and 422 for empty items", async () => {
    const app = wire();
    expect(
      (await app.fulfillment.advance({ fulfillmentId: "missing", to: "cancelled" })).status,
    ).toBe(404);
    expect((await app.fulfillment.create({ orderRef: "o", items: [] })).status).toBe(422);
  });
});
