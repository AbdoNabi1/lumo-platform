import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type {
  Authenticator,
  Cache,
  Clock,
  IdGenerator,
  IdempotencyClaim,
  IdempotencyKeyStore,
  Principal,
  RateLimiter,
} from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { InMemoryAuditTrail } from "../infrastructure/in-memory-audit-trail";
import { createAdminHttpApi } from "./server";

const staff: Principal = { id: "staff-1", kind: "staff", roles: ["admin"] };
const clock: Clock = { now: () => new Date("2026-07-05T00:00:00.000Z") };

function fakes() {
  const cacheStore = new Map<string, unknown>();
  const claims = new Set<string>();
  const cache: Cache = {
    get: async <T>(k: string) => (cacheStore.get(k) as T | undefined) ?? null,
    set: async (k, v) => void cacheStore.set(k, JSON.parse(JSON.stringify(v))),
    delete: async (k) => void cacheStore.delete(k),
    has: async (k) => cacheStore.has(k),
  };
  const idempotencyKeys: IdempotencyKeyStore = {
    claim: async (key): Promise<IdempotencyClaim | null> => {
      if (claims.has(key)) return null;
      claims.add(key);
      return { key, token: "t", release: async () => claims.delete(key) };
    },
  };
  const rateLimiter: RateLimiter = {
    consume: async () => ({ allowed: true, remaining: 99, retryAfterMs: 0 }),
  };
  const authenticator: Authenticator = {
    verify: async (token) => (token === "good" ? staff : null),
  };
  let n = 0;
  const idGenerator: IdGenerator = { generate: () => crypto.randomUUID() + `-${(n += 1)}` };
  return { cache, idempotencyKeys, rateLimiter, authenticator, idGenerator };
}

const authed = {
  authorization: "Bearer good",
  "x-tenant-id": "t-1",
  "content-type": "application/json",
};

describe("Admin HTTP API (end to end, in-process)", () => {
  let app: FastifyInstance;
  const auditTrail = new InMemoryAuditTrail();

  beforeAll(async () => {
    const f = fakes();
    app = await createAdminHttpApi({
      serializer: new InMemoryEventSerializer(),
      idGenerator: f.idGenerator,
      clock,
      auditTrail,
      authenticator: f.authenticator,
      rateLimiter: f.rateLimiter,
      idempotencyKeys: f.idempotencyKeys,
      responseCache: f.cache,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it("places and refunds an order through transport → facade → use case → domain", async () => {
    const placed = await app.inject({
      method: "POST",
      url: "/api/v1/orders",
      headers: authed,
      payload: {
        customerRef: "customer-1",
        currency: "USD",
        items: [{ productId: "p-1", name: "Toy Wagon", unitPriceAmountMinor: 1999, quantity: 2 }],
        shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
      },
    });
    expect(placed.statusCode).toBe(201);
    const orderId = placed.json().orderId as string;

    // Business-rule errors surface through the context's own presenter (409, unpaid refund).
    const refused = await app.inject({
      method: "POST",
      url: `/api/v1/orders/${orderId}/refund`,
      headers: { authorization: authed.authorization, "x-tenant-id": authed["x-tenant-id"] },
    });
    expect(refused.statusCode).toBe(409);

    // Authorization decisions were audited (ADR-0009) for every action.
    expect(auditTrail.snapshot().map((e) => e.permission)).toEqual(
      expect.arrayContaining(["orders:place", "orders:refund"]),
    );
  });

  it("marks an order paid through the dedicated mark-paid route (Sprint A1)", async () => {
    const placed = await app.inject({
      method: "POST",
      url: "/api/v1/orders",
      headers: authed,
      payload: {
        customerRef: "customer-1",
        currency: "USD",
        items: [{ productId: "p-1", name: "Toy Wagon", unitPriceAmountMinor: 1999, quantity: 2 }],
        shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
      },
    });
    const orderId = placed.json().orderId as string;

    const paid = await app.inject({
      method: "POST",
      url: `/api/v1/orders/${orderId}/mark-paid`,
      headers: authed,
      payload: { paymentRef: "payment-1" },
    });
    expect(paid.statusCode).toBe(200);
    expect(paid.json().status).toBe("paid");

    expect(auditTrail.snapshot().map((e) => e.permission)).toEqual(
      expect.arrayContaining(["orders:mark_paid"]),
    );
  });

  it("rejects asserting payment completion via the generic advance route (Sprint A1, 422)", async () => {
    const placed = await app.inject({
      method: "POST",
      url: "/api/v1/orders",
      headers: authed,
      payload: {
        customerRef: "customer-1",
        currency: "USD",
        items: [{ productId: "p-1", name: "Toy Wagon", unitPriceAmountMinor: 1999, quantity: 2 }],
        shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
      },
    });
    const orderId = placed.json().orderId as string;

    const rejected = await app.inject({
      method: "POST",
      url: `/api/v1/orders/${orderId}/advance`,
      headers: authed,
      payload: { toStatus: "paid" },
    });
    expect(rejected.statusCode).toBe(422);
    expect(rejected.json().code).toBe("VALIDATION");
  });

  it("rejects invalid bodies at the boundary with 422 field issues (zod)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/orders",
      headers: authed,
      payload: { customerRef: "", currency: "US", items: [] },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe("VALIDATION");
  });

  it("requires authentication and a tenant", async () => {
    expect(
      (await app.inject({ method: "POST", url: "/api/v1/orders", payload: {} })).statusCode,
    ).toBe(401);
    const noTenant = await app.inject({
      method: "POST",
      url: "/api/v1/orders",
      headers: { authorization: "Bearer good" },
      payload: {},
    });
    expect(noTenant.statusCode).toBe(403);
  });

  it("publishes the OpenAPI document for the versioned admin surface", async () => {
    const spec = (await app.inject({ url: "/openapi.json" })).json();
    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining([
        "/api/v1/orders",
        "/api/v1/products",
        "/api/v1/orders/{orderId}/refund",
      ]),
    );
  });
});
