import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireShipping } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-07-12T00:00:00.000Z") };

function wire() {
  return wireShipping({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

async function newShipmentId(app: ReturnType<typeof wire>): Promise<string> {
  const created = await app.shipping.create({
    fulfillmentRef: "f1",
    orderRef: "o1",
    carrier: "ups",
    service: "ground",
    packages: [{ reference: "pkg-1", itemRefs: ["p1"], weightGrams: 500 }],
  });
  expect(created.status).toBe(201);
  return (created.body as { shipmentId: string }).shipmentId;
}

describe("shipping (end to end)", () => {
  it("creates, labels, ships, delivers — with canonical events; rejects invalid transitions", async () => {
    const app = wire();
    const id = await newShipmentId(app);

    // Illegal jump (created → delivered) is rejected by the transition table (409).
    expect((await app.shipping.advance({ shipmentId: id, to: "delivered" })).status).toBe(409);

    // Buy a label via the carrier port (provider-agnostic) → label_created + tracking assigned.
    const labelled = await app.shipping.createLabelAction({ shipmentId: id, destination: { country: "US", postalCode: "12345" } });
    expect((labelled.body as { status: string }).status).toBe("label_created");

    await app.shipping.advance({ shipmentId: id, to: "carrier_accepted" });
    await app.shipping.advance({ shipmentId: id, to: "in_transit" });
    await app.shipping.track({ shipmentId: id, code: "in_transit", location: "hub-1" });
    await app.shipping.advance({ shipmentId: id, to: "out_for_delivery" });
    const delivered = await app.shipping.advance({ shipmentId: id, to: "delivered" });
    expect((delivered.body as { status: string }).status).toBe("delivered");

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining([
        "shipping.shipment.created",
        "shipping.label.created",
        "shipping.carrier.accepted",
        "shipping.shipment.in_transit",
        "shipping.tracking.updated",
        "shipping.shipment.out_for_delivery",
        "shipping.shipment.delivered",
      ]),
    );
  });

  it("voids a label then re-creates it (carrier-agnostic, retry-safe)", async () => {
    const app = wire();
    const id = await newShipmentId(app);
    await app.shipping.createLabelAction({ shipmentId: id });
    const voided = await app.shipping.voidLabelAction({ shipmentId: id });
    expect((voided.body as { status: string }).status).toBe("label_voided");
    const relabelled = await app.shipping.createLabelAction({ shipmentId: id });
    expect((relabelled.body as { status: string }).status).toBe("label_created");
  });

  it("processes a carrier webhook once and dedupes replays (replay-safe)", async () => {
    const app = wire();
    const id = await newShipmentId(app);
    await app.shipping.createLabelAction({ shipmentId: id });
    await app.shipping.advance({ shipmentId: id, to: "carrier_accepted" });

    const first = await app.shipping.webhook({ shipmentId: id, carrier: "ups", webhookEventId: "evt_1", kind: "in_transit" });
    expect((first.body as { processed: boolean; status: string }).processed).toBe(true);
    expect((first.body as { status: string }).status).toBe("in_transit");

    const replay = await app.shipping.webhook({ shipmentId: id, carrier: "ups", webhookEventId: "evt_1", kind: "in_transit" });
    expect((replay.body as { processed: boolean }).processed).toBe(false);
  });

  it("returns 404 for an unknown shipment and 422 for empty packages", async () => {
    const app = wire();
    expect((await app.shipping.advance({ shipmentId: "missing", to: "cancelled" })).status).toBe(404);
    expect(
      (await app.shipping.create({ fulfillmentRef: "f1", orderRef: "o1", carrier: "ups", service: "ground", packages: [] })).status,
    ).toBe(422);
  });

  it("decides the carrier/service itself when the caller (Fulfillment) names none (architecture correction, 2026-07-26)", async () => {
    const app = wire();
    const created = await app.shipping.create({
      fulfillmentRef: "f1",
      orderRef: "o1",
      packages: [{ reference: "pkg-1", itemRefs: ["p1"], weightGrams: 500 }],
    });
    expect(created.status).toBe(201);
    expect((created.body as { status: string }).status).toBe("created");
  });
});
