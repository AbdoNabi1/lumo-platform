import { describe, expect, it } from "vitest";
import type { IdGenerator } from "@platform/contracts";
import { UniqueEntityId } from "@platform/domain";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { InMemoryOutboxStore, OutboxWriter, rootEventContext } from "@platform/messaging";
import { Shipment } from "../domain/shipment";
import { Carrier, CarrierService } from "../domain/value-objects/carrier";
import { ShipmentPackage } from "../domain/value-objects/shipment-package";
import { ShippingEventTranslator } from "./shipping-event-translator";
import { InMemoryShipmentRepository } from "./in-memory-shipment-repository";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}

// Sprint A0 precondition scaffolding for A8's Fulfillment->Shipping idempotency — the domain
// aggregate carries no idempotencyKey field yet, so this stays a dormant, always-null lookup until
// A8 wires it up. Proven here so the port + adapter shape are correct now, ahead of that wiring.
describe("ShipmentRepository.findByIdempotencyKey (Sprint A0 precondition)", () => {
  it("always returns null — no code path writes an idempotency key yet", async () => {
    const outbox = new OutboxWriter({
      store: new InMemoryOutboxStore(),
      translator: new ShippingEventTranslator(),
      serializer: new InMemoryEventSerializer(),
      clock: { now: () => new Date("2026-07-26T00:00:00.000Z") },
      producer: "shipping",
    });
    const repo = new InMemoryShipmentRepository({
      outbox,
      context: rootEventContext(sequentialIds()),
    });
    const shipment = Shipment.create(
      UniqueEntityId.from("shipment-1"),
      {
        fulfillmentRef: "f1",
        orderRef: "o1",
        carrier: must(Carrier.create("ups")),
        service: must(CarrierService.create("ground")),
        packages: [must(ShipmentPackage.create("pkg-1", ["p1"], 500))],
      },
      "evt-1",
      new Date("2026-07-26T00:00:00.000Z"),
    );
    await repo.save(shipment);

    expect(await repo.findByIdempotencyKey("f1", "any-key")).toBeNull();
  });
});
