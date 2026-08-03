import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { Authenticator, Cache, Clock, IdGenerator, IdempotencyClaim, IdempotencyKeyStore, Principal, RateLimiter } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { InMemoryAuditTrail } from "../infrastructure/in-memory-audit-trail";
import { createAdminHttpApi } from "./server";

const staff: Principal = { id: "staff-1", kind: "staff", roles: ["admin"] };
const clock: Clock = { now: () => new Date("2026-07-22T00:00:00.000Z") };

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
  const rateLimiter: RateLimiter = { consume: async () => ({ allowed: true, remaining: 99, retryAfterMs: 0 }) };
  const authenticator: Authenticator = { verify: async (token) => (token === "good" ? staff : null) };
  let n = 0;
  const idGenerator: IdGenerator = { generate: () => crypto.randomUUID() + `-${(n += 1)}` };
  return { cache, idempotencyKeys, rateLimiter, authenticator, idGenerator };
}

const authed = { authorization: "Bearer good", "x-tenant-id": "tenant-local" };

/**
 * Phase 8.1 end-to-end smoke suite — the "is the platform actually runnable" checklist from the
 * sprint brief, everything that CAN be verified without a live Docker stack (no Postgres/Redis/
 * Kafka/Hydra/Keto here, same constraint every sprint has recorded since 2.2.5): health endpoints,
 * JWT-shaped auth (fake `Authenticator`, same fidelity as every other e2e test in this file set —
 * the real Hydra/JwtVerifier wiring is `packages/auth`'s own, already-tested surface), the admin UI
 * being reachable, and every read route this sprint added or fixed actually resolving through the
 * full transport → facade → use case → repository chain. Seed-backed data assertions (products
 * existing, etc.) need the live seed script against real Postgres — not repeated here structurally,
 * since `admin-http.e2e.test.ts` already proves the read path shape with in-memory data.
 */
describe("Phase 8.1 smoke suite (end to end, in-process, no live infra)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    const f = fakes();
    app = await createAdminHttpApi({
      serializer: new InMemoryEventSerializer(),
      idGenerator: f.idGenerator,
      clock,
      auditTrail: new InMemoryAuditTrail(),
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

  describe("platform boots + health", () => {
    it("liveness", async () => {
      expect((await app.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(200);
    });
    it("readiness (honestly reports its own composed health checks)", async () => {
      const res = await app.inject({ method: "GET", url: "/readyz" });
      expect([200, 503]).toContain(res.statusCode);
    });
    it("metrics", async () => {
      expect((await app.inject({ method: "GET", url: "/metrics" })).statusCode).toBe(200);
    });
    it("OpenAPI docs + spec", async () => {
      expect((await app.inject({ method: "GET", url: "/docs" })).statusCode).toBe(200);
      expect((await app.inject({ method: "GET", url: "/openapi.json" })).statusCode).toBe(200);
    });
    it("frozen admin UI is reachable, unauthenticated", async () => {
      const res = await app.inject({ method: "GET", url: "/admin" });
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-type"]).toContain("text/html");
    });
  });

  describe("JWT / auth works", () => {
    it("rejects a missing bearer token", async () => {
      expect((await app.inject({ method: "GET", url: "/api/v1/products", headers: { "x-tenant-id": "tenant-local" } })).statusCode).toBe(401);
    });
    it("rejects an invalid bearer token", async () => {
      expect((await app.inject({ method: "GET", url: "/api/v1/products", headers: { authorization: "Bearer garbage", "x-tenant-id": "tenant-local" } })).statusCode).toBe(401);
    });
    it("accepts a valid bearer token + tenant", async () => {
      expect((await app.inject({ method: "GET", url: "/api/v1/products", headers: authed })).statusCode).toBe(200);
    });
  });

  describe("read routes resolve (Catalog/Pricing/Inventory)", () => {
    it("product list loads", async () => {
      const res = await app.inject({ method: "GET", url: "/api/v1/products", headers: authed });
      expect(res.statusCode).toBe(200);
      expect(res.json().items).toEqual(expect.any(Array));
    });
    it("category list loads", async () => {
      const res = await app.inject({ method: "GET", url: "/api/v1/categories", headers: authed });
      expect(res.statusCode).toBe(200);
      expect(res.json().items).toEqual(expect.any(Array));
    });
    it("collection list loads", async () => {
      const res = await app.inject({ method: "GET", url: "/api/v1/collections", headers: authed });
      expect(res.statusCode).toBe(200);
      expect(res.json().items).toEqual(expect.any(Array));
    });
    it("pricing resolves", async () => {
      const res = await app.inject({ method: "GET", url: "/api/v1/prices", headers: authed });
      expect(res.statusCode).toBe(200);
      expect(res.json().items).toEqual(expect.any(Array));
    });
    it("inventory resolves", async () => {
      const res = await app.inject({ method: "GET", url: "/api/v1/inventory", headers: authed });
      expect(res.statusCode).toBe(200);
      expect(res.json().items).toEqual(expect.any(Array));
    });
  });

  describe("newly-exposed read APIs (Phase 8.1 gap closures)", () => {
    it("feature flags list", async () => {
      const res = await app.inject({ method: "GET", url: "/api/v1/feature-flags", headers: authed });
      expect(res.statusCode).toBe(200);
      expect(res.json().items).toEqual(expect.any(Array));
    });
    it("feature registry catalog", async () => {
      const res = await app.inject({ method: "GET", url: "/api/v1/feature-registry/features", headers: authed });
      expect(res.statusCode).toBe(200);
      expect(res.json().features).toEqual(expect.any(Array));
    });
    it("feature registry validation report", async () => {
      expect((await app.inject({ method: "GET", url: "/api/v1/feature-registry/validation", headers: authed })).statusCode).toBe(200);
    });
    it("customer-360 journey state (no data yet ⇒ a valid empty state, not an error)", async () => {
      const res = await app.inject({ method: "GET", url: "/api/v1/customer-360/journey-state?visitorId=v-1", headers: authed });
      expect(res.statusCode).toBe(200);
      expect(res.json().state).toBeDefined();
    });
    it("security identity overview", async () => {
      const res = await app.inject({ method: "GET", url: "/api/v1/security/identity-overview", headers: authed });
      expect(res.statusCode).toBe(200);
      expect(res.json().total).toBe(0);
    });
    it("security permission explorer", async () => {
      const res = await app.inject({ method: "GET", url: "/api/v1/security/permission-explorer", headers: authed });
      expect(res.statusCode).toBe(200);
      expect(res.json().roles).toEqual(expect.any(Array));
    });
    it("platform KPI snapshot is now a GET (correctness fix)", async () => {
      expect((await app.inject({ method: "GET", url: "/api/v1/platform/kpis", headers: authed })).statusCode).toBe(200);
    });
  });

  describe("Phase 9 hardening — Analytics semantic-layer catalog (read-only)", () => {
    it("metric catalog lists the canonical Finance metrics", async () => {
      const res = await app.inject({ method: "GET", url: "/api/v1/analytics/metrics", headers: authed });
      expect(res.statusCode).toBe(200);
      const metrics = res.json() as readonly { readonly id: string }[];
      expect(metrics.length).toBeGreaterThan(0);
      expect(metrics.some((m) => m.id === "finance.gross_margin")).toBe(true);
    });
    it("dimension catalog resolves", async () => {
      expect((await app.inject({ method: "GET", url: "/api/v1/analytics/dimensions", headers: authed })).statusCode).toBe(200);
    });
    it("still requires auth (analytics catalog is admin-only, unlike the public storefront reads below)", async () => {
      expect((await app.inject({ method: "GET", url: "/api/v1/analytics/metrics" })).statusCode).toBe(401);
    });
  });

  describe("Phase 9 hardening — public storefront reads (no admin credentials)", () => {
    it("product list loads with NO authorization header at all", async () => {
      const res = await app.inject({
        method: "GET",
        url: "/api/v1/public/products",
        headers: { "x-tenant-id": "tenant-local" },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().items).toEqual(expect.any(Array));
    });
    it("category/collection/price/inventory public reads all resolve unauthenticated", async () => {
      for (const path of ["categories", "collections", "prices", "inventory"]) {
        const res = await app.inject({
          method: "GET",
          url: `/api/v1/public/${path}`,
          headers: { "x-tenant-id": "tenant-local" },
        });
        expect(res.statusCode).toBe(200);
      }
    });
    it("still 403s with no tenant header (public skips auth, not tenant resolution)", async () => {
      const res = await app.inject({ method: "GET", url: "/api/v1/public/products" });
      expect(res.statusCode).toBe(403);
    });
  });
});
