import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { zodToJsonSchema } from "zod-to-json-schema";
import type {
  AuthenticatedContext,
  Authenticator,
  ClaimsAuthenticator,
  Cache,
  IdGenerator,
  IdempotencyKeyStore,
  Permission,
  Principal,
  RateLimiter,
} from "@platform/contracts";
import type { HealthReport, HealthRegistry } from "@platform/health";
import {
  AuthenticationError,
  AuthorizationError,
  ValidationError,
  type Logger,
} from "@platform/utils";
import { mapError } from "./error-mapping";
import type { RequestContext, RouteDefinition, TransportResponse } from "./route";
import { resolveTenant, type TenantResolver } from "./tenant-resolution";

/**
 * Per-request signals a guard MAY consume for a context-aware authorization decision (zero-trust). Built
 * by the transport from the verified request and passed to {@link PermissionGuard.ensure}. Every field is
 * optional and additive: the default `AdminGuard` ignores it (RBAC over principal + permission), while the
 * P2.0.2 `SecurityPermissionGuard` uses it to feed `EvaluateAccess` (session / device / IP → risk / policy).
 */
export interface GuardRequestContext {
  /** The authenticated session id (OIDC `sid` claim) — a human principal needs a valid Security session. */
  readonly sessionId?: string;
  readonly ip?: string;
  readonly userAgent?: string;
  /** Opaque device reference from the `x-device-id` header (device-trust signal). */
  readonly deviceRef?: string;
  readonly tenantId?: string;
}

/**
 * Structural twin of `apps/admin`'s `AdminGuard` (the policy-enforcement point, ADR-0007/0009).
 * Declared structurally because packages must never import apps (fitness rule) — the composition
 * root injects the real guard, so there is exactly ONE policy engine. The optional `context` is
 * additive (P2.0.2): existing two-argument guards remain structurally assignable and simply ignore it.
 */
export interface PermissionGuard {
  ensure(
    principal: Principal,
    permission: Permission,
    context?: GuardRequestContext,
  ): Promise<TransportResponse | null>;
}

/**
 * Optional metrics sink (F5 / G-19). The transport records one datapoint per response and can
 * append its Prometheus text to `/metrics`. A tiny port so `@platform/http` never depends on a
 * metrics registry — the composition root injects the implementation.
 */
export interface HttpMetricsSink {
  recordHttp(method: string, status: number, durationMs: number): void;
  renderHttp(): string;
  /**
   * H2-7: optional so every existing implementation and every test fake stays valid unchanged.
   * When present, called with each `/readyz` report so an implementation can update its own
   * dependency/readiness gauges (`health-server.ts` already does this for the worker/scheduler's
   * non-Fastify surface — this is the same call, for the API).
   */
  updateHealth?(report: HealthReport): void;
}

export interface HttpServerDeps {
  readonly logger: Logger;
  readonly idGenerator: IdGenerator;
  readonly authenticator: Authenticator;
  readonly guard: PermissionGuard;
  /** Optional metrics sink (F5); when present, requests are counted and appended to `/metrics`. */
  readonly metrics?: HttpMetricsSink;
  readonly tenantResolvers: readonly TenantResolver[];
  readonly rateLimiter: RateLimiter;
  /** Requests allowed per window per (tenant, principal) bucket. */
  readonly rateLimit: { readonly limit: number; readonly windowMs: number };
  readonly idempotencyKeys: IdempotencyKeyStore;
  /** Response-replay store for idempotent routes (Sprint 2.3/2.4 contract). */
  readonly responseCache: Cache;
  readonly health: HealthRegistry;
  readonly api: { readonly title: string; readonly description: string };
}

interface ReplaySnapshot {
  readonly status: number;
  readonly body: unknown;
}

const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;

declare module "fastify" {
  interface FastifyRequest {
    requestId: string;
    correlationId: string;
    principal: Principal | null;
    tenantId: string | null;
    /** Raw JSON body bytes, captured before parsing (C2-2) — see `RequestContext.rawBody`. */
    rawBody?: Buffer;
  }
}

/**
 * The production HTTP composition (Sprint 2.6, D-047). Fastify is INFRASTRUCTURE only: routes
 * are framework-independent `RouteDefinition`s; every cross-cutting concern is an injected port.
 * Request pipeline: requestId/correlation → authenticate → tenant-resolution-first (ADR-0008;
 * no application code runs tenant-less) → authorize (single policy engine via the injected
 * guard) → rate limit → zod-parse → idempotency claim/replay → handler → uniform error mapping.
 * `/healthz` (liveness), `/readyz` (readiness via HealthRegistry), `/metrics` (process-level
 * Prometheus text; runtime metrics ride G-19), `/docs` + `/openapi.json` (generated from the
 * same zod schemas that validate — the spec can never drift from enforcement).
 */
export function createHttpServer(deps: HttpServerDeps): FastifyInstance {
  const app = Fastify({ logger: false, genReqId: () => deps.idGenerator.generate() });
  const startedAt = Date.now();

  app.decorateRequest("requestId", "");
  app.decorateRequest("correlationId", "");
  app.decorateRequest("principal", null);
  app.decorateRequest("tenantId", null);
  app.decorateRequest("rawBody", undefined);

  // C2-2: captures the exact wire bytes before JSON-parsing them — a webhook signature (e.g.
  // Stripe's `Stripe-Signature`) is computed over these bytes verbatim, and re-serializing the
  // already-parsed body can never reproduce them byte-for-byte. Behaviourally identical to
  // Fastify's built-in JSON parser for every existing route (same `JSON.parse`, same error
  // shape via `normalizeFastifyError`'s 400 mapping below); the only addition is stashing the
  // buffer first.
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer" },
    (request, body: Buffer, done) => {
      request.rawBody = body;
      if (body.length === 0) {
        done(null, undefined);
        return;
      }
      try {
        done(null, JSON.parse(body.toString("utf8")) as unknown);
      } catch (error) {
        done(error as Error, undefined);
      }
    },
  );

  app.addHook("onRequest", async (request, reply) => {
    request.requestId = String(request.id);
    request.correlationId = header(request, "x-correlation-id") ?? request.requestId;
    void reply.header("x-request-id", request.requestId);
    void reply.header("x-correlation-id", request.correlationId);
    const traceparent = header(request, "traceparent");
    if (traceparent !== null) void reply.header("traceparent", traceparent);
    applySecurityHeaders(request, reply);
  });

  app.addHook("onResponse", async (request, reply) => {
    // F5: one datapoint per response, from the elapsed time Fastify already measured.
    deps.metrics?.recordHttp(request.method, reply.statusCode, reply.elapsedTime);
    deps.logger.info("http request", {
      method: request.method,
      path: request.url,
      status: reply.statusCode,
      requestId: request.requestId,
      correlationId: request.correlationId,
      tenantId: request.tenantId,
      durationMs: Math.round(reply.elapsedTime),
    });
  });

  app.setErrorHandler((error, request, reply) => {
    const mapped = mapError(normalizeFastifyError(error), request.correlationId);
    if (mapped.status >= 500) {
      deps.logger.error("http request failed", {
        requestId: request.requestId,
        correlationId: request.correlationId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    void reply.status(mapped.status).send(mapped.envelope);
  });

  registerOperationalEndpoints(app, deps, startedAt);
  return app;
}

/** Registers versioned business routes + OpenAPI. Call once with every route, then `ready()`. */
export async function registerRoutes(
  app: FastifyInstance,
  deps: HttpServerDeps,
  routes: readonly RouteDefinition<never, never, never>[] | readonly RouteDefinition[],
): Promise<void> {
  await app.register(swagger, {
    openapi: {
      info: { title: deps.api.title, description: deps.api.description, version: "1.0.0" },
      components: {
        securitySchemes: {
          bearerAuth: { type: "http", scheme: "bearer" },
        },
      },
    },
  });
  await app.register(swaggerUi, { routePrefix: "/docs" });
  app.get("/openapi.json", async () => app.swagger());

  for (const route of routes) {
    const url = `/api/v${route.version}${route.path}`;
    app.route({
      method: route.method,
      url,
      schema: {
        summary: route.summary,
        tags: [`v${route.version}`],
        security: route.public === true ? [] : [{ bearerAuth: [] }],
        ...(route.schema.body ? { body: zodToJsonSchema(route.schema.body) } : {}),
        ...(route.schema.params ? { params: zodToJsonSchema(route.schema.params) } : {}),
        ...(route.schema.querystring
          ? { querystring: zodToJsonSchema(route.schema.querystring) }
          : {}),
      },
      // zod is the runtime validator (Fastify's ajv is bypassed for parsing fidelity).
      validatorCompiler: () => () => true,
      handler: async (request, reply) => {
        const response = await executeRoute(route, request, deps);
        void reply.status(response.status).send(response.body);
      },
    });
  }
}

const PUBLIC_PRINCIPAL: Principal = { id: "public", kind: "customer", roles: [] };

async function executeRoute(
  route: RouteDefinition,
  request: FastifyRequest,
  deps: HttpServerDeps,
): Promise<TransportResponse> {
  // 1. Authenticate (Authenticator port; claims-aware adapters — JwtVerifier/Kratos, Sprint
  //    2.7 — expose verified claims for tenant resolution; null ⇒ 401). A `public` route (Phase 9
  //    hardening) accepts anonymous traffic instead — it resolves to a fixed principal rather than
  //    running the same verification every authenticated route requires.
  let principal: Principal;
  let claims: Record<string, unknown>;
  if (route.public === true) {
    principal = PUBLIC_PRINCIPAL;
    claims = {};
  } else {
    const token = bearerToken(request);
    const authContext: AuthenticatedContext | null =
      token === null
        ? null
        : isClaimsAuthenticator(deps.authenticator)
          ? await deps.authenticator.verifyWithClaims(token)
          : await deps.authenticator
              .verify(token)
              .then((p) => (p === null ? null : { principal: p, claims: {} }));
    if (authContext === null) {
      throw new AuthenticationError();
    }
    principal = authContext.principal;
    claims = authContext.claims as Record<string, unknown>;
  }
  request.principal = principal;

  // 2. Tenant-resolution-first (ADR-0008): nothing below runs tenant-less, public routes included
  //    (a storefront read is still scoped to one merchant's catalog via `x-tenant-id`).
  const tenantId = resolveTenant(deps.tenantResolvers, {
    headers: request.headers as Record<string, string | undefined>,
    hostname: request.hostname,
    principal,
    claims,
  });
  if (tenantId === null) {
    throw new AuthorizationError("No tenant resolved for this request");
  }
  request.tenantId = tenantId;

  // 3. Authorize through the single policy engine (the app injects AdminGuard, or — when zero-trust
  //    enforcement is enabled, P2.0.2 — SecurityPermissionGuard). Skipped entirely for a `public`
  //    route: there is no real principal for a policy engine to decide about, and running one
  //    against the fixed public principal would only ever produce one hardcoded answer that a guard
  //    implementation could just as easily get wrong (e.g. an AllowAll default silently "deciding"
  //    a permission that was never actually checked).
  if (route.public !== true) {
    const sessionId = sessionClaim(claims);
    const userAgent = request.headers["user-agent"];
    const deviceHeader = request.headers["x-device-id"];
    const deviceRef = Array.isArray(deviceHeader) ? deviceHeader[0] : deviceHeader;
    const guardContext: GuardRequestContext = {
      ...(sessionId !== undefined ? { sessionId } : {}),
      ...(request.ip !== undefined ? { ip: request.ip } : {}),
      ...(userAgent !== undefined ? { userAgent } : {}),
      ...(deviceRef !== undefined ? { deviceRef } : {}),
      tenantId,
    };
    const denied = await deps.guard.ensure(principal, route.permission, guardContext);
    if (denied !== null) {
      return denied;
    }
  }

  // 4. Rate limit. Per (tenant, principal) bucket for authenticated routes — port throws on infra
  //    failure and this surface fails CLOSED (admin/API tier; doc 14 §3). A `public` route buckets
  //    per (tenant, caller IP) instead: every anonymous visitor shares the same fixed principal id,
  //    so a per-principal bucket would let one visitor's traffic throttle every other visitor of the
  //    same storefront.
  const rateLimitKey =
    route.public === true
      ? `rl:${tenantId}:public:${request.ip}`
      : `rl:${tenantId}:${principal.id}`;
  const decision = await deps.rateLimiter.consume(
    rateLimitKey,
    deps.rateLimit.limit,
    deps.rateLimit.windowMs,
  );
  if (!decision.allowed) {
    return {
      status: 429,
      body: {
        code: "RATE_LIMITED",
        message: "Rate limit exceeded",
        retryable: true,
        fields: [],
        retryAfterMs: decision.retryAfterMs,
      },
    };
  }

  // 5. Validate at the boundary (zod); domain validation stays in the domain.
  const body = parseWith(route.schema.body, request.body, "body");
  const params = parseWith(route.schema.params, request.params, "params");
  const query = parseWith(route.schema.querystring, request.query, "querystring");

  const context: RequestContext = {
    tenantId,
    principal,
    requestId: request.requestId,
    correlationId: request.correlationId,
    ...(request.rawBody !== undefined ? { rawBody: new Uint8Array(request.rawBody) } : {}),
    headers: request.headers as Record<string, string | string[] | undefined>,
  };

  // 6. Idempotency for unsafe methods (claim → execute → snapshot; duplicates replay).
  const idempotencyKey = header(request, "idempotency-key");
  if (route.idempotent === true && idempotencyKey !== null) {
    const cacheKey = `tenant:${tenantId}:idem:${idempotencyKey}`;
    const replay = await deps.responseCache.get<ReplaySnapshot>(cacheKey);
    if (replay !== null) {
      return { status: replay.status, body: replay.body };
    }
    const claim = await deps.idempotencyKeys.claim(cacheKey, IDEMPOTENCY_TTL_SECONDS);
    if (claim === null) {
      return {
        status: 409,
        body: {
          code: "CONFLICT",
          message: "A request with this Idempotency-Key is already in flight",
          retryable: true,
          fields: [],
        },
      };
    }
    try {
      const response = await route.handle({ body, params, query, context });
      await deps.responseCache.set<ReplaySnapshot>(
        cacheKey,
        { status: response.status, body: response.body },
        IDEMPOTENCY_TTL_SECONDS,
      );
      return response;
    } catch (error) {
      await claim.release(); // failed execution frees the client's retry path
      throw error;
    }
  }

  return route.handle({ body, params, query, context });
}

function registerOperationalEndpoints(
  app: FastifyInstance,
  deps: HttpServerDeps,
  startedAt: number,
): void {
  app.get("/healthz", async () => ({ status: "ok" })); // liveness: the process responds
  app.get("/readyz", async (_request, reply) => {
    const report = await deps.health.run();
    // H2-7: previously never called on the API's HTTP surface — `runtime_ready`/
    // `runtime_dependency_up` were populated for the worker/scheduler (health-server.ts) but never
    // for the tier that serves customer traffic, leaving RuntimeNotReady/DependencyDown blind to it.
    deps.metrics?.updateHealth?.(report);
    return reply.status(report.status === "unhealthy" ? 503 : 200).send(report);
  });
  app.get("/metrics", async (_request, reply) => {
    const memory = process.memoryUsage();
    const lines = [
      "# TYPE process_uptime_seconds gauge",
      `process_uptime_seconds ${(Date.now() - startedAt) / 1000}`,
      "# TYPE process_resident_memory_bytes gauge",
      `process_resident_memory_bytes ${memory.rss}`,
      "# TYPE nodejs_heap_used_bytes gauge",
      `nodejs_heap_used_bytes ${memory.heapUsed}`,
    ];
    // F5: append the injected HTTP metrics (request counts + durations), when present.
    const httpMetrics = deps.metrics?.renderHttp();
    const body = httpMetrics ? `${lines.join("\n")}\n${httpMetrics}\n` : `${lines.join("\n")}\n`;
    return reply.type("text/plain; version=0.0.4").send(body);
  });
}

function parseWith<T>(
  schema: { safeParse(input: unknown): unknown } | undefined,
  input: unknown,
  where: string,
): T {
  if (schema === undefined) return undefined as T;
  const result = (
    schema as {
      safeParse(i: unknown): {
        success: boolean;
        data?: T;
        error?: { issues: { path: (string | number)[]; message: string }[] };
      };
    }
  ).safeParse(input);
  if (!result.success) {
    throw new ValidationError(
      `Invalid request ${where}`,
      (result.error?.issues ?? []).map((issue) => ({
        field: issue.path.join(".") || where,
        message: issue.message,
      })),
    );
  }
  return result.data as T;
}

function isClaimsAuthenticator(a: Authenticator): a is ClaimsAuthenticator {
  return (
    "verifyWithClaims" in a && typeof (a as ClaimsAuthenticator).verifyWithClaims === "function"
  );
}

function bearerToken(request: FastifyRequest): string | null {
  const value = header(request, "authorization");
  if (value === null || !value.toLowerCase().startsWith("bearer ")) return null;
  const token = value.slice(7).trim();
  return token.length > 0 ? token : null;
}

/**
 * Baseline security-headers layer (Phase 9 hardening — this transport shipped with none). Applied
 * to every response. `Content-Security-Policy` is scoped to the pure-JSON `/api/v*` surface only —
 * completely safe there, since a JSON response never executes a script or loads a resource, so a
 * strict `default-src 'none'` cannot break anything — and deliberately left unset for `/docs`
 * (Swagger UI needs its own inline scripts/styles) and `/admin` (the frozen HTML prototype), so
 * this can never be the thing that silently breaks either.
 */
function applySecurityHeaders(request: FastifyRequest, reply: FastifyReply): void {
  void reply.header("x-content-type-options", "nosniff");
  void reply.header("x-frame-options", "DENY");
  void reply.header("referrer-policy", "no-referrer");
  void reply.header("strict-transport-security", "max-age=31536000; includeSubDomains");
  if (request.url.startsWith("/api/v")) {
    void reply.header("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
  }
}

function header(request: FastifyRequest, name: string): string | null {
  const value = request.headers[name];
  if (typeof value === "string" && value.length > 0) return value;
  if (Array.isArray(value) && value.length > 0) return value[0] ?? null;
  return null;
}

/** Fastify wraps some errors (404 route, body parse) — normalize to domain errors. */
function normalizeFastifyError(error: unknown): unknown {
  const statusCode = (error as { statusCode?: number }).statusCode;
  if (statusCode === 400) {
    return new ValidationError("Malformed request", [
      { field: "body", message: (error as Error).message },
    ]);
  }
  return error;
}

/**
 * The session id claim carries different names across identity providers: OIDC convention is `sid`,
 * but `KratosSessionAuthenticator` (`packages/auth/src/kratos.ts`) produces `session_id` (P2.0.3).
 * Reading only `sid` silently resolved to `undefined` under Kratos, denying every human once
 * zero-trust enforcement is on. Read under either name so the guard's session gate actually works
 * regardless of which claims-producing authenticator the runtime is composed with.
 */
function sessionClaim(claims: Record<string, unknown>): string | undefined {
  for (const key of ["sid", "session_id"]) {
    const value = claims[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}
