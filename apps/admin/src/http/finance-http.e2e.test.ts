import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type {
  AccessControl,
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
const clock: Clock = { now: () => new Date("2026-07-15T00:00:00.000Z") };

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
  const authenticator: Authenticator = { verify: async (token) => (token === "good" ? staff : null) };
  let n = 0;
  const idGenerator: IdGenerator = { generate: () => `${crypto.randomUUID()}-${(n += 1)}` };
  return { cache, idempotencyKeys, rateLimiter, authenticator, idGenerator };
}

const authed = {
  authorization: "Bearer good",
  "x-tenant-id": "t-1",
  "content-type": "application/json",
};

async function buildApp(accessControl?: AccessControl): Promise<FastifyInstance> {
  const f = fakes();
  return createAdminHttpApi({
    serializer: new InMemoryEventSerializer(),
    idGenerator: f.idGenerator,
    clock,
    auditTrail: new InMemoryAuditTrail(),
    authenticator: f.authenticator,
    rateLimiter: f.rateLimiter,
    idempotencyKeys: f.idempotencyKeys,
    responseCache: f.cache,
    appEnv: "local",
    ...(accessControl ? { accessControl } : {}),
  });
}

describe("Finance Admin HTTP (end to end, in-process)", () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await buildApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it("creates an account through transport → guard → facade → use case → domain (201)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/finance/accounts",
      headers: authed,
      payload: { code: "1000", name: "Cash", type: "asset", currency: "USD" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().id).toBeTruthy();
  });

  it("rejects an invalid body at the zod boundary (422)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/finance/accounts",
      headers: authed,
      payload: { code: "1000", name: "Cash", type: "not-a-type", currency: "US" },
    });
    expect(res.statusCode).toBe(422);
  });

  it("requires authentication (401)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/finance/accounts",
      headers: { "content-type": "application/json", "x-tenant-id": "t-1" },
      payload: { code: "1000", name: "Cash", type: "asset", currency: "USD" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("posts a balanced manual adjustment (201) and rejects an unbalanced one (409)", async () => {
    const ok = await app.inject({
      method: "POST",
      url: "/api/v1/finance/journals",
      headers: authed,
      payload: {
        reference: "ADJ-1",
        currency: "USD",
        occurredAt: "2026-07-15T00:00:00.000Z",
        legs: [
          { accountRef: "cash", direction: "debit", amountMinor: 1000 },
          { accountRef: "equity", direction: "credit", amountMinor: 1000 },
        ],
      },
    });
    expect(ok.statusCode).toBe(201);

    const bad = await app.inject({
      method: "POST",
      url: "/api/v1/finance/journals",
      headers: authed,
      payload: {
        reference: "ADJ-2",
        currency: "USD",
        occurredAt: "2026-07-15T00:00:00.000Z",
        legs: [
          { accountRef: "cash", direction: "debit", amountMinor: 1000 },
          { accountRef: "equity", direction: "credit", amountMinor: 900 },
        ],
      },
    });
    expect(bad.statusCode).toBe(409);
  });

  it("serves the trial balance (200) and reports a missing read model (404)", async () => {
    // A fresh app (empty ledger) — a prior test's manual journals reference account refs that were
    // never created as accounts, which the trial-balance query correctly rejects (needs account types).
    const fresh = await buildApp();
    try {
      const trial = await fresh.inject({
        method: "GET",
        url: "/api/v1/finance/statements/trial-balance?currency=USD",
        headers: authed,
      });
      expect(trial.statusCode).toBe(200);
      expect(trial.json().isBalanced).toBe(true);

      const missing = await fresh.inject({
        method: "GET",
        url: "/api/v1/finance/read-models/profit/none",
        headers: authed,
      });
      expect(missing.statusCode).toBe(404);
    } finally {
      await fresh.close();
    }
  });

  it("queries read models with pagination params (200 empty page) and validates limit (422)", async () => {
    const page = await app.inject({
      method: "GET",
      url: "/api/v1/finance/read-models?model=profit&limit=10&sort=periodKey&order=asc",
      headers: authed,
    });
    expect(page.statusCode).toBe(200);
    expect(page.json()).toEqual({ items: [], nextCursor: null, total: 0 });

    const badLimit = await app.inject({
      method: "GET",
      url: "/api/v1/finance/read-models?model=profit&limit=9999",
      headers: authed,
    });
    expect(badLimit.statusCode).toBe(422); // limit > 200 rejected at the zod boundary
  });

  it("enforces RBAC at the guard — a denied principal gets 403 and never reaches the use case", async () => {
    const denyAll: AccessControl = { authorize: async () => false };
    const guarded = await buildApp(denyAll);
    try {
      const res = await guarded.inject({
        method: "POST",
        url: "/api/v1/finance/accounts",
        headers: authed,
        payload: { code: "1000", name: "Cash", type: "asset", currency: "USD" },
      });
      expect(res.statusCode).toBe(403);
    } finally {
      await guarded.close();
    }
  });
});
