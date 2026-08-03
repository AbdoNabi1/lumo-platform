import { z } from "zod";
import type { IdGenerator } from "@platform/contracts";
import type { Database } from "@platform/db";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { DeliveryState, EventState } from "@platform/tracking";
import { PrismaEventRecordStore } from "./prisma-event-record-store";

export interface TrackingReadRoutesDeps {
  readonly prisma: Database;
  readonly idGenerator: IdGenerator;
}

const eventIdParams = z.object({ eventId: z.string().min(1) });

const listQuery = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  eventName: z.string().optional(),
  eventState: z.string().optional(),
  deliveryState: z.string().optional(),
  limit: z.coerce.number().int().positive().max(500).optional(),
});

/**
 * Read-only HTTP surface for the Universal Event & Tracking Platform's Event Inspector (P5,
 * ADR-0032) — Phase 9 hardening. `PrismaEventRecordStore` (`apps/runtime/src/tracking/`) has
 * implemented `EventRecordStorePort` (`get`/`query`) since M6.2, wired for the ingest path's own
 * needs but never exposed over HTTP; this reuses the SAME adapter class read-only (a second,
 * stateless instance — safe, since unlike `TrackingRegistryHandle` this store holds no per-process
 * state to duplicate) rather than building a new query engine. Mounted directly on the Runtime
 * Gateway's HTTP server (`http-api.module.ts`), not a parallel API surface — same guard/rate-limit/
 * tenant-resolution pipeline every admin route already runs through.
 */
export function trackingReadRoutes(deps: TrackingReadRoutesDeps): readonly RouteDefinition[] {
  const store = new PrismaEventRecordStore(deps.prisma as never, deps.idGenerator);

  return [
    defineRoute({
      method: "GET",
      path: "/tracking/events",
      version: 1,
      permission: "tracking:read",
      summary: "Query captured tracking events (Event Inspector) by time range / name / state",
      schema: { querystring: listQuery },
      handle: async ({ query, context }) => {
        const records = await store.query({
          tenantId: context.tenantId,
          from: query.from,
          to: query.to,
          eventName: query.eventName,
          eventState: query.eventState as EventState | undefined,
          deliveryState: query.deliveryState as DeliveryState | undefined,
          limit: query.limit,
        });
        return { status: 200, body: records };
      },
    }),
    defineRoute({
      method: "GET",
      path: "/tracking/events/:eventId",
      version: 1,
      permission: "tracking:read",
      summary: "Get one tracking event's full record (stage/destination/retry history)",
      schema: { params: eventIdParams },
      // `EventRecordStorePort.get` takes no tenantId (an eventId is globally unique) — the same
      // reason `replay-runtime.ts`'s `resolveScope` tenant-checks a single-scope replay on top of the
      // port. Same defense here: a cross-tenant record is reported not-found, never leaked, so an
      // authenticated principal of one tenant can't probe another tenant's event ids.
      handle: async ({ params, context }) => {
        const record = await store.get(params.eventId);
        if (record === null || record.tenantId !== context.tenantId) {
          return { status: 404, body: { error: { message: `event "${params.eventId}" not found` } } };
        }
        return { status: 200, body: record };
      },
    }),
  ] as readonly RouteDefinition[];
}
