import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const identifierTypeSchema = z.enum([
  "visitor_id",
  "client_id",
  "browser_id",
  "device_id",
  "session_id",
  "email_hash",
  "phone_hash",
  "customer_id",
  "external_id",
]);

const identifierQuery = z.object({
  identifierType: identifierTypeSchema,
  identifierValue: z.string().min(1),
});
const profileQuery = identifierQuery.extend({
  expectedFields: z.string().optional(),
});
const visitorQuery = z.object({ visitorId: z.string().min(1) });

/**
 * The v1 admin HTTP surface for Customer-360's read side (Profile Engine, Identity Engine history,
 * Session-Stitching journey — Phases 6.2/6.3, Phase 8.1 gap-only read exposure). Pure delegation to
 * `Customer360AdminController` — no business logic here, no write routes (context write-side stays
 * unexposed, out of scope for this pass).
 */
export function customer360Routes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "GET",
      path: "/customer-360/profile",
      version: 1,
      permission: "customer360:read",
      summary: "Merged customer profile view for an identifier (Completeness/Freshness/Confidence/Sources)",
      schema: { querystring: profileQuery },
      handle: ({ query, context }) =>
        admin.customer360.getProfile(context.principal, {
          identifierType: query.identifierType,
          identifierValue: query.identifierValue,
          expectedFields: query.expectedFields?.split(","),
        }),
    }),
    defineRoute({
      method: "GET",
      path: "/customer-360/identity-timeline",
      version: 1,
      permission: "customer360:read",
      summary: "Identity Engine's history view for an identifier (observed links + merge/split decisions)",
      schema: { querystring: identifierQuery },
      handle: ({ query, context }) =>
        admin.customer360.getIdentityTimeline(context.principal, {
          identifierType: query.identifierType,
          identifierValue: query.identifierValue,
        }),
    }),
    defineRoute({
      method: "GET",
      path: "/customer-360/journey-timeline",
      version: 1,
      permission: "customer360:read",
      summary: "Session Stitching Engine's history view for a visitor (sessions + journey transitions)",
      schema: { querystring: visitorQuery },
      handle: ({ query, context }) =>
        admin.customer360.getJourneyTimeline(context.principal, { visitorId: query.visitorId }),
    }),
    defineRoute({
      method: "GET",
      path: "/customer-360/journey-state",
      version: 1,
      permission: "customer360:read",
      summary: "A visitor's current journey position (session count, current session, span)",
      schema: { querystring: visitorQuery },
      handle: ({ query, context }) =>
        admin.customer360.getJourneyState(context.principal, { visitorId: query.visitorId }),
    }),
  ] as readonly RouteDefinition[];
}
