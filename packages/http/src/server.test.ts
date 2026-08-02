import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import type {
  Authenticator,
  Cache,
  ClaimsAuthenticator,
  IdempotencyClaim,
  IdempotencyKeyStore,
  Principal,
  RateLimiter,
} from "@platform/contracts";
import { HealthRegistry } from "@platform/health";
import type { Logger } from "@platform/utils";
import {
  createHttpServer,
  registerRoutes,
  type GuardRequestContext,
  type HttpServerDeps,
} from "./server";
import { defineRoute } from "./route";
import { headerTenantResolver } from "./tenant-resolution";

const staff: Principal = { id: "staff-1", kind: "staff", roles: ["admin"] };

function silentLogger(): Logger {
  const log: Logger = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    child: () => log,
  };
  return log;
}

function fakeCache(): Cache {
  const store = new Map<string, unknown>();
  return {
    async get<T>(key: string): Promise<T | null> {
      return (store.get(key) as T | undefined) ?? null;
    },
    async set<T>(key: string, value: T): Promise<void> {
      store.set(key, JSON.parse(JSON.stringify(value)));
    },
    async delete(key: string): Promise<void> {
      store.delete(key);
    },
    async has(key: string): Promise<boolean> {
      return store.has(key);
    },
  };
}

function fakeIdempotencyStore(): IdempotencyKeyStore {
  const claims = new Set<string>();
  return {
    async claim(key: string): Promise<IdempotencyClaim | null> {
      if (claims.has(key)) return null;
      claims.add(key);
      return {
        key,
        token: "t",
        release: async () => claims.delete(key),
      };
    },
  };
}

interface TestOverrides {
  readonly rateLimiter?: RateLimiter;
  readonly authenticator?: Authenticator | ClaimsAuthenticator;
  readonly denyPermissions?: boolean;
  /** Observes the request context the transport hands the guard (session/device/IP). */
  readonly onGuard?: (context?: GuardRequestContext) => void;
}

let handled: unknown[] = [];

async function buildServer(overrides: TestOverrides = {}): Promise<FastifyInstance> {
  const deps: HttpServerDeps = {
    logger: silentLogger(),
    idGenerator: { generate: () => crypto.randomUUID() },
    authenticator:
      overrides.authenticator ??
      ({ verify: async (token) => (token === "good" ? staff : null) } satisfies Authenticator),
    guard: {
      ensure: async (_principal, permission, context) => {
        overrides.onGuard?.(context);
        return overrides.denyPermissions === true
          ? {
              status: 403,
              body: {
                code: "FORBIDDEN",
                message: `Missing permission "${permission}"`,
                retryable: false,
                fields: [],
              },
            }
          : null;
      },
    },
    tenantResolvers: [headerTenantResolver],
    rateLimiter:
      overrides.rateLimiter ??
      ({
        consume: async () => ({ allowed: true, remaining: 99, retryAfterMs: 0 }),
      } satisfies RateLimiter),
    rateLimit: { limit: 100, windowMs: 60_000 },
    idempotencyKeys: fakeIdempotencyStore(),
    responseCache: fakeCache(),
    health: new HealthRegistry(),
    api: { title: "Lumo Admin API", description: "test" },
  };

  const app = createHttpServer(deps);
  handled = [];
  await registerRoutes(app, deps, [
    defineRoute({
      method: "POST",
      path: "/widgets",
      version: 1,
      permission: "widgets:create",
      idempotent: true,
      summary: "Create a widget",
      schema: {
        body: z.object({ name: z.string().min(1), quantity: z.number().int().positive() }),
      },
      handle: async ({ body, context }) => {
        handled.push({ body, tenantId: context.tenantId });
        return { status: 201, body: { id: "w-1", name: body.name } };
      },
    }),
  ]);
  await app.ready();
  return app;
}

const good = {
  headers: {
    authorization: "Bearer good",
    "x-tenant-id": "t-1",
    "content-type": "application/json",
  },
};

describe("HTTP transport", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildServer();
  });

  afterAll(async () => {
    await app.close();
  });

  it("rejects unauthenticated requests with 401 + uniform envelope", async () => {
    const res = await app.inject({ method: "POST", url: "/api/v1/widgets", payload: {} });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ code: "UNAUTHENTICATED" });
  });

  it("rejects tenant-less requests with 403 before any handler runs", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/widgets",
      headers: { authorization: "Bearer good" },
      payload: { name: "a", quantity: 1 },
    });
    expect(res.statusCode).toBe(403);
    expect(handled).toHaveLength(0);
  });

  it("maps permission denial through the injected guard (single policy engine)", async () => {
    const denying = await buildServer({ denyPermissions: true });
    const res = await denying.inject({
      method: "POST",
      url: "/api/v1/widgets",
      ...good,
      payload: { name: "a", quantity: 1 },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toContain("widgets:create");
    await denying.close();
  });

  // The zero-trust guard gates human principals on the session id, and the platform's two authenticators
  // name that claim differently (`sid` from a JWT, `session_id` from Kratos whoami). Reading only `sid`
  // silently dropped the Kratos case, denying every human once enforcement is on.
  it.each([
    ["sid", "sid-from-jwt"],
    ["session_id", "sid-from-kratos"],
  ])("passes the verified session id to the guard under the %s claim", async (claim, value) => {
    let seen: GuardRequestContext | undefined;
    const app = await buildServer({
      authenticator: {
        verify: async () => staff,
        verifyWithClaims: async () => ({ principal: staff, claims: { [claim]: value } }),
      },
      onGuard: (context) => {
        seen = context;
      },
    });
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/widgets",
      headers: { ...good.headers, "x-device-id": "device-9" },
      payload: { name: "a", quantity: 1 },
    });
    expect(res.statusCode).toBeLessThan(300);
    expect(seen?.sessionId).toBe(value);
    expect(seen?.deviceRef).toBe("device-9");
    await app.close();
  });

  it("returns 429 with retryAfterMs when the rate limiter denies", async () => {
    const limited = await buildServer({
      rateLimiter: { consume: async () => ({ allowed: false, remaining: 0, retryAfterMs: 1234 }) },
    });
    const res = await limited.inject({
      method: "POST",
      url: "/api/v1/widgets",
      ...good,
      payload: { name: "a", quantity: 1 },
    });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: "RATE_LIMITED", retryAfterMs: 1234 });
    await limited.close();
  });

  it("zod-validates the body and returns 422 with field issues", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/widgets",
      ...good,
      payload: { name: "", quantity: -2 },
    });
    expect(res.statusCode).toBe(422);
    const body = res.json();
    expect(body.code).toBe("VALIDATION");
    expect(body.fields.map((f: { field: string }) => f.field)).toEqual(
      expect.arrayContaining(["name", "quantity"]),
    );
  });

  it("handles the happy path with tenant context and echoes request/correlation ids", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/widgets",
      headers: { ...good.headers, "x-correlation-id": "corr-42" },
      payload: { name: "Wagon", quantity: 2 },
    });
    expect(res.statusCode).toBe(201);
    expect(res.headers["x-correlation-id"]).toBe("corr-42");
    expect(res.headers["x-request-id"]).toBeTruthy();
    expect(handled.at(-1)).toMatchObject({ tenantId: "t-1", body: { name: "Wagon" } });
  });

  it("replays the first response for a repeated Idempotency-Key (safe replay)", async () => {
    const key = crypto.randomUUID();
    const first = await app.inject({
      method: "POST",
      url: "/api/v1/widgets",
      headers: { ...good.headers, "idempotency-key": key },
      payload: { name: "Once", quantity: 1 },
    });
    const before = handled.length;
    const second = await app.inject({
      method: "POST",
      url: "/api/v1/widgets",
      headers: { ...good.headers, "idempotency-key": key },
      payload: { name: "Once", quantity: 1 },
    });
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect(second.json()).toEqual(first.json());
    expect(handled.length).toBe(before); // handler did NOT run again
  });

  it("serves liveness, readiness, and Prometheus-format process metrics", async () => {
    expect((await app.inject({ url: "/healthz" })).statusCode).toBe(200);
    const ready = await app.inject({ url: "/readyz" });
    expect(ready.statusCode).toBe(200);
    expect(ready.json()).toMatchObject({ status: "healthy" });
    const metrics = await app.inject({ url: "/metrics" });
    expect(metrics.statusCode).toBe(200);
    expect(metrics.body).toContain("process_uptime_seconds");
  });

  it("generates OpenAPI from the SAME zod schemas that validate (spec cannot drift)", async () => {
    const res = await app.inject({ url: "/openapi.json" });
    expect(res.statusCode).toBe(200);
    const spec = res.json();
    const operation = spec.paths["/api/v1/widgets"].post;
    expect(operation.summary).toBe("Create a widget");
    expect(operation.requestBody.content["application/json"].schema.required).toEqual(
      expect.arrayContaining(["name", "quantity"]),
    );
    expect(spec.info.title).toBe("Lumo Admin API");
  });
});
