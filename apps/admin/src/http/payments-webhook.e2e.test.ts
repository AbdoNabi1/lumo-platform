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
import { createAdminHttpApi } from "./server";

/**
 * C2-2/C2-6, end to end: proves `POST /api/v1/payments/webhook` is reachable through the REAL
 * server, without the Authorization header every other Payments route requires — a PSP has no
 * admin Bearer token to present — and that it drives the EXISTING `RecordWebhook` use case for
 * real (a payment intent created through the normal authenticated flow actually transitions).
 */

const staff: Principal = { id: "staff-1", kind: "staff", roles: ["admin"] };
const clock: Clock = { now: () => new Date("2026-08-05T00:00:00.000Z") };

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

describe("PSP webhook ingress, end to end (C2-2/C2-6)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    const f = fakes();
    app = await createAdminHttpApi({
      serializer: new InMemoryEventSerializer(),
      idGenerator: f.idGenerator,
      clock,
      authenticator: f.authenticator,
      rateLimiter: f.rateLimiter,
      idempotencyKeys: f.idempotencyKeys,
      responseCache: f.cache,
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it("records a webhook with NO Authorization header — unlike every other Payments route", async () => {
    // Create the intent the normal (authenticated, staff-guarded) way first.
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/payment-intents",
      headers: {
        authorization: "Bearer good",
        "x-tenant-id": "t-1",
        "content-type": "application/json",
      },
      payload: { orderRef: "order-1", amountMinor: 3500, currency: "USD" },
    });
    expect(created.statusCode).toBe(201);
    const paymentIntentId = created.json().paymentIntentId as string;

    // Confirm the contrast: the same-shaped request WITHOUT a webhook route requires auth.
    const unauthorizedCapture = await app.inject({
      method: "POST",
      url: `/api/v1/payment-intents/${paymentIntentId}/capture`,
      headers: { "x-tenant-id": "t-1" },
    });
    expect(unauthorizedCapture.statusCode).toBe(401);

    // The webhook route: NO Authorization header, only a tenant (public routes still resolve one).
    // `kind: "cancelled"` — a fresh intent's status is "created" (Sprint 4.8 full lifecycle,
    // PaymentIntent.createIntent), whose transition table only allows created -> processing/
    // cancelled; a PSP cancellation webhook is exactly this case and needs no other admin action
    // first (authorize/capture go through a separate lifecycle this route does not touch).
    const webhook = await app.inject({
      method: "POST",
      url: "/api/v1/payments/webhook",
      headers: { "x-tenant-id": "t-1", "content-type": "application/json" },
      payload: {
        paymentIntentId,
        provider: "stripe",
        eventId: "evt-1",
        kind: "cancelled",
        signature: "sig-anything", // the offline stub verifies unconditionally — disclosed (C2-2)
      },
    });
    expect(webhook.statusCode).toBe(200);
    expect(webhook.json()).toMatchObject({
      paymentIntentId,
      status: "cancelled",
      duplicate: false,
    });

    // Replay is idempotent (ProcessedWebhookStore, existing RecordWebhook behavior — unchanged).
    const replay = await app.inject({
      method: "POST",
      url: "/api/v1/payments/webhook",
      headers: { "x-tenant-id": "t-1", "content-type": "application/json" },
      payload: {
        paymentIntentId,
        provider: "stripe",
        eventId: "evt-1",
        kind: "cancelled",
        signature: "sig-anything",
      },
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().duplicate).toBe(true);
  });

  it("still requires a tenant — public does not mean unscoped", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/payments/webhook",
      headers: { "content-type": "application/json" },
      payload: {
        paymentIntentId: "pi-x",
        provider: "stripe",
        eventId: "evt-x",
        kind: "captured",
        signature: "sig",
      },
    });
    expect(res.statusCode).toBe(403);
  });

  it("rejects a malformed body at the boundary (zod) — no signature, no paymentIntentId", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/payments/webhook",
      headers: { "x-tenant-id": "t-1", "content-type": "application/json" },
      payload: {},
    });
    expect(res.statusCode).toBe(422);
  });
});
