import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireInventory } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-06-30T00:00:00.000Z") };

function wire() {
  return wireInventory({
    serializer: new InMemoryEventSerializer(),
    idGenerator: sequentialIds(),
    clock,
  });
}

describe("inventory (end to end)", () => {
  it("receives then reserves stock, emitting inventory.adjusted via the outbox", async () => {
    const app = wire();

    const received = await app.inventory.receive({
      productId: "product-1",
      warehouseId: "wh-1",
      quantity: 10,
    });
    expect(received.status).toBe(200);

    const reserved = await app.inventory.reserve({
      productId: "product-1",
      warehouseId: "wh-1",
      quantity: 4,
      reference: "order-1",
    });
    expect(reserved.status).toBe(201);
    expect((reserved.body as { available: number }).available).toBe(6);

    const count = await app.drainOutbox();
    expect(count).toBe(2); // received + reserved
    expect(app.deliveredEventTypes).toContain("inventory.inventory_item.adjusted");
  });

  it("rejects reserving more than available (409)", async () => {
    const app = wire();
    await app.inventory.receive({ productId: "product-2", warehouseId: "wh-1", quantity: 3 });

    const response = await app.inventory.reserve({
      productId: "product-2",
      warehouseId: "wh-1",
      quantity: 5,
      reference: "order-2",
    });
    expect(response.status).toBe(409);
  });

  it("returns 404 when reserving an unknown item", async () => {
    const app = wire();
    const response = await app.inventory.reserve({
      productId: "missing",
      warehouseId: "wh-1",
      quantity: 1,
      reference: "order-3",
    });
    expect(response.status).toBe(404);
  });

  it("rejects an invalid quantity (422)", async () => {
    const app = wire();
    const response = await app.inventory.receive({
      productId: "product-3",
      warehouseId: "wh-1",
      quantity: 0,
    });
    expect(response.status).toBe(422);
  });

  it("commits a reservation — stock leaves (on-hand and reserved both drop)", async () => {
    const app = wire();
    await app.inventory.receive({ productId: "prod-c", warehouseId: "wh-1", quantity: 10 });
    const reserved = await app.inventory.reserve({
      productId: "prod-c",
      warehouseId: "wh-1",
      quantity: 4,
      reference: "order-c",
    });
    const reservationId = (reserved.body as { reservationId: string }).reservationId;

    const committed = await app.inventory.commit({
      productId: "prod-c",
      warehouseId: "wh-1",
      reservationId,
    });
    expect(committed.status).toBe(200);
    expect(committed.body).toEqual({ onHand: 6, available: 6 });

    // Committing the same reservation again fails — it was consumed.
    expect(
      (await app.inventory.commit({ productId: "prod-c", warehouseId: "wh-1", reservationId }))
        .status,
    ).toBe(409);
  });

  it("transfers available stock between warehouses in one transaction", async () => {
    const app = wire();
    await app.inventory.receive({ productId: "prod-t", warehouseId: "wh-a", quantity: 10 });
    await app.inventory.receive({ productId: "prod-t", warehouseId: "wh-b", quantity: 2 });

    const transfer = await app.inventory.transfer({
      productId: "prod-t",
      fromWarehouseId: "wh-a",
      toWarehouseId: "wh-b",
      quantity: 3,
    });
    expect(transfer.status).toBe(200);
    expect(transfer.body).toEqual({ fromAvailable: 7, toAvailable: 5 });

    // Same-warehouse transfer is rejected at the boundary (422); over-available is a rule error (409).
    expect(
      (
        await app.inventory.transfer({
          productId: "prod-t",
          fromWarehouseId: "wh-a",
          toWarehouseId: "wh-a",
          quantity: 1,
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await app.inventory.transfer({
          productId: "prod-t",
          fromWarehouseId: "wh-a",
          toWarehouseId: "wh-b",
          quantity: 999,
        })
      ).status,
    ).toBe(409);
  });

  it("manages the warehouse registry (register, dedupe, deactivate), emitting warehouse events", async () => {
    const app = wire();
    const registered = await app.warehouses.register({ code: "MAIN", name: "Main DC" });
    expect(registered.status).toBe(201);
    const warehouseId = (registered.body as { warehouseId: string }).warehouseId;

    expect((await app.warehouses.register({ code: "main", name: "Dup" })).status).toBe(409);
    expect((await app.warehouses.register({ code: "bad code", name: "X" })).status).toBe(422);

    expect((await app.warehouses.deactivate({ warehouseId })).status).toBe(200);
    expect((await app.warehouses.deactivate({ warehouseId })).status).toBe(409);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toContain("inventory.warehouse.registered");
    expect(app.deliveredEventTypes).toContain("inventory.warehouse.deactivated");
  });
});
