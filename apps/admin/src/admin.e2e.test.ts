import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator, Principal } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireAdmin } from "./composition";
import { InMemoryAuditTrail } from "./infrastructure/in-memory-audit-trail";

const staff: Principal = { id: "staff-1", kind: "staff", roles: ["admin"] };

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-06-30T00:00:00.000Z") };

function wire() {
  return wireAdmin({
    serializer: new InMemoryEventSerializer(),
    idGenerator: sequentialIds(),
    clock,
    appEnv: "local",
  });
}

describe("admin wiring (end to end)", () => {
  it("drives each frozen Phase-1 screen through its owning context and relays the events", async () => {
    const admin = wire();

    // Products screen → Catalog
    const created = await admin.products.createProduct(staff, {
      sku: "P-1",
      name: "Toy Wagon",
      slug: "toy-wagon",
      variants: [{ sku: "P-1-RED", priceAmountMinor: 1999, currency: "USD" }],
    });
    expect(created.status).toBe(201);
    const productId = (created.body as { id: string }).id;
    expect((await admin.products.publishProduct(staff, { productId })).status).toBe(200);
    expect(
      (await admin.products.createCategory(staff, { name: "Wagons", slug: "wagons" })).status,
    ).toBe(201);

    // Inventory screen → Inventory
    expect(
      (await admin.inventory.receiveStock(staff, { productId, warehouseId: "wh-1", quantity: 10 }))
        .status,
    ).toBe(200);

    // Customers screen → Identity
    const customer = await admin.customers.registerCustomer(staff, {
      email: "alice@example.com",
      name: "Alice",
    });
    expect(customer.status).toBe(201);

    // Orders screen → Orders
    const order = await admin.orders.placeOrder(staff, {
      customerRef: "customer-1",
      currency: "USD",
      items: [{ productId, name: "Toy Wagon", unitPriceAmountMinor: 1999, quantity: 2 }],
      shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
    });
    expect(order.status).toBe(201);

    // Discounts/Coupons screens → Pricing
    expect(
      (await admin.pricing.createPriceList(staff, { name: "Retail", currency: "USD" })).status,
    ).toBe(201);

    // Events from every context flow through the aggregated outbox drain. Catalog now also emits
    // `product.created` (on create) and `category.created` (Sprint 1) alongside `product.published`.
    const published = await admin.drainOutbox();
    expect(published).toBe(6);
    expect(admin.deliveredEventTypes).toEqual(
      expect.arrayContaining([
        "catalog.product.created",
        "catalog.product.published",
        "catalog.category.created",
        "inventory.inventory_item.adjusted",
        "identity.customer.registered",
        "orders.order.placed",
      ]),
    );
  });

  it("delegates presentation unchanged — validation errors surface as 422", async () => {
    const admin = wire();
    const response = await admin.customers.registerCustomer(staff, {
      email: "not-an-email",
      name: "X",
    });
    expect(response.status).toBe(422);
  });

  it("delegates not-found unchanged — publishing a missing product is 404", async () => {
    const admin = wire();
    const response = await admin.products.publishProduct(staff, { productId: "missing" });
    expect(response.status).toBe(404);
  });

  it("delegates business-rule errors unchanged — refunding an unpaid order is 409", async () => {
    const admin = wire();
    const order = await admin.orders.placeOrder(staff, {
      customerRef: "customer-1",
      currency: "USD",
      items: [{ productId: "p1", name: "Item", unitPriceAmountMinor: 500, quantity: 1 }],
      shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
    });
    const orderId = (order.body as { orderId: string }).orderId;
    expect((await admin.orders.refundOrder(staff, { orderId })).status).toBe(409);
  });

  it("denies an action with 403 when the access control refuses the permission", async () => {
    const admin = wireAdmin({
      serializer: new InMemoryEventSerializer(),
      idGenerator: sequentialIds(),
      clock,
      accessControl: { authorize: async () => false },
      appEnv: "local",
    });

    const response = await admin.orders.refundOrder(staff, { orderId: "o-1" });

    expect(response.status).toBe(403);
    expect((response.body as { code: string }).code).toBe("FORBIDDEN");
  });

  it("records every authorization decision on the immutable audit trail", async () => {
    const auditTrail = new InMemoryAuditTrail();
    const admin = wireAdmin({
      serializer: new InMemoryEventSerializer(),
      idGenerator: sequentialIds(),
      clock,
      accessControl: { authorize: async (_p, permission) => permission !== "orders:refund" },
      auditTrail,
    });

    await admin.products.createCategory(staff, { name: "Wagons", slug: "wagons" });
    await admin.orders.refundOrder(staff, { orderId: "o-1" });

    expect(auditTrail.snapshot()).toEqual([
      {
        principalId: "staff-1",
        principalKind: "staff",
        permission: "categories:create",
        decision: "allow",
        occurredAt: "2026-06-30T00:00:00.000Z",
      },
      {
        principalId: "staff-1",
        principalKind: "staff",
        permission: "orders:refund",
        decision: "deny",
        occurredAt: "2026-06-30T00:00:00.000Z",
      },
    ]);
  });
});

describe("wireAdmin — fail-loud accessControl/auditTrail (Phase 9 hardening)", () => {
  const baseDeps = { serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock };

  it("throws when neither accessControl nor auditTrail nor appEnv is supplied (omission is the strict case)", () => {
    expect(() => wireAdmin(baseDeps)).toThrow(/accessControl.*auditTrail/);
  });

  it("throws when appEnv is a deployed environment but accessControl/auditTrail are still missing", () => {
    expect(() => wireAdmin({ ...baseDeps, appEnv: "production" })).toThrow(/accessControl.*auditTrail/);
  });

  it("throws when only ONE of the two is supplied outside local", () => {
    expect(() =>
      wireAdmin({ ...baseDeps, appEnv: "staging", accessControl: { authorize: async () => true } }),
    ).toThrow(/accessControl.*auditTrail/);
  });

  it("does NOT throw when appEnv is explicitly local, preserving the permissive dev/test default", () => {
    expect(() => wireAdmin({ ...baseDeps, appEnv: "local" })).not.toThrow();
  });

  it("does NOT throw outside local when both are supplied explicitly", () => {
    expect(() =>
      wireAdmin({
        ...baseDeps,
        appEnv: "production",
        accessControl: { authorize: async () => true },
        auditTrail: new InMemoryAuditTrail(),
      }),
    ).not.toThrow();
  });
});
