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
      appEnv: "local",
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

  it("marks a legacy order paid through the one authoritative mark-paid action (Sprint A1)", async () => {
    const placed = await app.inject({
      method: "POST",
      url: "/api/v1/orders",
      headers: authed,
      payload: {
        customerRef: "customer-2",
        currency: "USD",
        items: [{ productId: "p-1", name: "Toy Wagon", unitPriceAmountMinor: 1999, quantity: 1 }],
        shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
      },
    });
    const orderId = placed.json().orderId as string;

    const paid = await app.inject({
      method: "POST",
      url: `/api/v1/orders/${orderId}/mark-paid`,
      headers: authed,
      payload: { paymentRef: "pay-1" },
    });
    expect(paid.statusCode).toBe(200);
    expect(paid.json().status).toBe("paid");

    expect(auditTrail.snapshot().map((e) => e.permission)).toEqual(
      expect.arrayContaining(["orders:mark_paid"]),
    );
  });

  it("rejects asserting payment completion through the generic transitions endpoint (Sprint A1 hardening)", async () => {
    const placed = await app.inject({
      method: "POST",
      url: "/api/v1/orders/from-checkout",
      headers: authed,
      payload: {
        checkoutRef: "checkout-1",
        customerRef: "customer-3",
        currency: "USD",
        items: [{ productRef: "p-1", name: "Toy Wagon", unitPriceMinor: 1999, quantity: 1 }],
        shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
      },
    });
    const orderId = placed.json().orderId as string;

    const res = await app.inject({
      method: "POST",
      url: `/api/v1/orders/${orderId}/transitions`,
      headers: authed,
      payload: { to: "payment_received", paymentRef: "caller-asserted-fake-payment" },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe("VALIDATION");
  });

  it("lists products through the read query (transport → facade → use case → repository)", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/products",
      headers: { authorization: authed.authorization, "x-tenant-id": authed["x-tenant-id"] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().items).toEqual(expect.any(Array));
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

  it("serves the frozen admin UI prototype unauthenticated at /admin", async () => {
    const res = await app.inject({ method: "GET", url: "/admin" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.body).toContain("Tiny Scholars — Admin dashboard (frozen prototype)");
  });

  it("publishes the OpenAPI document for the versioned admin surface", async () => {
    const spec = (await app.inject({ url: "/openapi.json" })).json();
    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining([
        "/api/v1/orders",
        "/api/v1/products",
        "/api/v1/orders/{orderId}/refund",
        "/api/v1/orders/from-checkout",
        "/api/v1/orders/{orderId}/transitions",
        "/api/v1/orders/{orderId}/mark-paid",
        "/api/v1/products/{productId}/media",
        "/api/v1/carts",
        "/api/v1/carts/{cartId}/merge",
        "/api/v1/checkouts",
        "/api/v1/checkouts/{checkoutSessionId}/order-draft",
        "/api/v1/payment-intents",
        "/api/v1/payment-intents/{paymentIntentId}/webhook",
        "/api/v1/fulfillments",
        "/api/v1/fulfillments/{fulfillmentId}/shipments",
        "/api/v1/fulfillments/{fulfillmentId}/webhook",
        "/api/v1/shipments",
        "/api/v1/shipments/{shipmentId}/label",
        "/api/v1/shipments/{shipmentId}/webhook",
        "/api/v1/returns",
        "/api/v1/returns/{returnId}/inspection",
        "/api/v1/returns/{returnId}/resolution",
        "/api/v1/notifications",
        "/api/v1/notifications/{notificationId}/send",
        "/api/v1/notifications/{notificationId}/callback",
        "/api/v1/promotions",
        "/api/v1/promotions/{promotionId}/evaluate",
        "/api/v1/coupons",
        "/api/v1/coupons/redemptions",
        "/api/v1/loyalty-accounts",
        "/api/v1/loyalty-accounts/{accountId}/earn",
        "/api/v1/wishlists",
        "/api/v1/wishlists/{wishlistId}/items",
        "/api/v1/reviews",
        "/api/v1/reviews/{reviewId}/moderation",
        "/api/v1/search-indexes",
        "/api/v1/search-indexes/documents",
        "/api/v1/recommendation-models",
        "/api/v1/recommendation-models/sets",
        "/api/v1/reports",
        "/api/v1/feature-flags",
        "/api/v1/experiments",
        "/api/v1/automation-workflows",
        "/api/v1/content/blocks",
        "/api/v1/localization/locales",
        "/api/v1/localization/sets",
        "/api/v1/media/folders",
        "/api/v1/media/assets",
        "/api/v1/seo/profiles",
        "/api/v1/seo/redirects",
        "/api/v1/seo/sitemaps",
        "/api/v1/components",
        "/api/v1/themes",
        "/api/v1/experiences",
        "/api/v1/experiences/canvas",
        "/api/v1/pages",
        "/api/v1/pages/templates",
        "/api/v1/tenants",
        "/api/v1/tenants/transitions",
        "/api/v1/workspaces",
        "/api/v1/plans",
        "/api/v1/plans/versions",
        "/api/v1/subscriptions",
        "/api/v1/feature-overrides",
        "/api/v1/merchant-capabilities",
        "/api/v1/subscriptions/policy",
        "/api/v1/workspaces/config",
        "/api/v1/entitlements/check",
        "/api/v1/plans/compare",
        "/api/v1/platform/kpis",
        "/api/v1/invoices",
        "/api/v1/credits",
        "/api/v1/users",
        "/api/v1/organizations",
        "/api/v1/memberships",
      ]),
    );
  });
});

describe("Identity access HTTP (end to end, in-process)", () => {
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
      appEnv: "local",
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it("creates a user + organization, adds a membership, and changes its role (transport → guard → Identity)", async () => {
    const user = await app.inject({
      method: "POST",
      url: "/api/v1/users",
      headers: authed,
      payload: { email: "ada@example.com", name: "Ada" },
    });
    expect(user.statusCode).toBe(201);
    const userId = user.json().userId as string;

    const org = await app.inject({
      method: "POST",
      url: "/api/v1/organizations",
      headers: authed,
      payload: { name: "Acme", slug: "acme" },
    });
    expect(org.statusCode).toBe(201);
    const organizationId = org.json().organizationId as string;

    const membership = await app.inject({
      method: "POST",
      url: "/api/v1/memberships",
      headers: authed,
      payload: { userId, organizationId, role: "member" },
    });
    expect(membership.statusCode).toBe(201);
    const membershipId = membership.json().membershipId as string;

    const changed = await app.inject({
      method: "PATCH",
      url: `/api/v1/memberships/${membershipId}`,
      headers: authed,
      payload: { role: "admin" },
    });
    expect(changed.statusCode).toBe(200);

    expect(auditTrail.snapshot().map((e) => e.permission)).toEqual(
      expect.arrayContaining(["users:create", "organizations:create", "memberships:add"]),
    );
  });

  it("rejects an invalid user body at the zod boundary (422) and requires authentication (401)", async () => {
    const invalid = await app.inject({
      method: "POST",
      url: "/api/v1/users",
      headers: authed,
      payload: { email: "ada@example.com", name: "" },
    });
    expect(invalid.statusCode).toBe(422);

    const unauth = await app.inject({
      method: "POST",
      url: "/api/v1/users",
      payload: { email: "x@example.com", name: "X" },
    });
    expect(unauth.statusCode).toBe(401);
  });
});
