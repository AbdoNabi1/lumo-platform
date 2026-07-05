import type { z } from "zod";
import type { Permission, Principal } from "@platform/contracts";

/** Everything a handler may use — resolved by middleware BEFORE the handler runs. */
export interface RequestContext {
  readonly tenantId: string;
  readonly principal: Principal;
  readonly requestId: string;
  readonly correlationId: string;
}

export interface TransportResponse {
  readonly status: number;
  readonly body: unknown;
}

/**
 * A framework-independent route definition (D-047). The handler receives PARSED input and the
 * request context and returns a transport-neutral response — exactly the shape the existing
 * context controllers already produce, so routes delegate with zero business logic. Fastify,
 * zod parsing, OpenAPI generation, and middleware are wired by `createHttpServer`; nothing in a
 * route definition imports Fastify.
 */
export interface RouteDefinition<TBody = unknown, TParams = unknown, TQuery = unknown> {
  readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Path WITHOUT the version prefix, e.g. `/products`. */
  readonly path: string;
  /** API version — becomes the `/api/v<n>` prefix and the OpenAPI tag group. */
  readonly version: 1;
  /** Required permission (`"<module>:<action>"`); enforced via the injected guard (ADR-0007/0009). */
  readonly permission: Permission;
  /** Idempotency-key support for unsafe methods (Sprint 2.3 store; replay via cache). */
  readonly idempotent?: boolean;
  readonly summary: string;
  readonly schema: {
    readonly body?: z.ZodType<TBody>;
    readonly params?: z.ZodType<TParams>;
    readonly querystring?: z.ZodType<TQuery>;
  };
  handle(input: {
    readonly body: TBody;
    readonly params: TParams;
    readonly query: TQuery;
    readonly context: RequestContext;
  }): Promise<TransportResponse>;
}

/** Identity helper that preserves inference for route authors. */
export function defineRoute<TBody, TParams, TQuery>(
  route: RouteDefinition<TBody, TParams, TQuery>,
): RouteDefinition<TBody, TParams, TQuery> {
  return route;
}
