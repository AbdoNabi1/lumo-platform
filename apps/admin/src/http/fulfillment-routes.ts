import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createFulfillmentBody = z.object({
  orderRef: z.string().min(1),
  items: z
    .array(
      z.object({
        productRef: z.string().min(1),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1),
});
const fulfillmentOrderIdParams = z.object({ fulfillmentOrderId: z.string().min(1) });
const advanceBody = z.object({ toStatus: z.string().min(1) });
const recordWebhookBody = z.object({
  carrier: z.string().min(1),
  eventId: z.string().min(1),
  kind: z.string().min(1),
});

/**
 * The Fulfillment admin HTTP surface (Sprint 4.9 — Fulfillment's first HTTP transport, per
 * `SPRINT_4_9_FULFILLMENT_CORE_REPORT.md` §2: "FulfillmentController + FulfillmentAdminController +
 * fulfillment-routes (5 versioned zod routes under /fulfillments: create / transitions / reserve /
 * shipments / webhook)"). Pure delegation — zod validates the boundary, the facade authorizes +
 * audits (AdminGuard), the context owns all behavior.
 */
export function fulfillmentRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/fulfillments",
      version: 1,
      permission: "fulfillment:create",
      idempotent: true,
      summary: "Open a fulfillment order for an order's items",
      schema: { body: createFulfillmentBody },
      handle: ({ body, context }) => admin.fulfillment.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/fulfillments/:fulfillmentOrderId/transitions",
      version: 1,
      permission: "fulfillment:advance",
      idempotent: true,
      summary:
        "Advance a fulfillment order to any status its current status's transition table allows",
      schema: { params: fulfillmentOrderIdParams, body: advanceBody },
      handle: ({ params, body, context }) =>
        admin.fulfillment.advance(context.principal, {
          fulfillmentOrderId: params.fulfillmentOrderId,
          toStatus: body.toStatus as Parameters<typeof admin.fulfillment.advance>[1]["toStatus"],
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/fulfillments/:fulfillmentOrderId/reserve",
      version: 1,
      permission: "fulfillment:reserve",
      summary: "Request a stock reservation via the InventoryPort",
      schema: { params: fulfillmentOrderIdParams },
      handle: ({ params, context }) => admin.fulfillment.reserve(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/fulfillments/:fulfillmentOrderId/shipments",
      version: 1,
      permission: "fulfillment:ship",
      idempotent: true,
      summary: "Request a shipment from the carrier via the ShippingProviderPort",
      schema: { params: fulfillmentOrderIdParams },
      handle: ({ params, context }) => admin.fulfillment.ship(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/fulfillments/:fulfillmentOrderId/webhook",
      version: 1,
      permission: "fulfillment:record_webhook",
      summary: "Record a carrier webhook (replay-safe)",
      schema: { params: fulfillmentOrderIdParams, body: recordWebhookBody },
      handle: ({ params, body, context }) =>
        admin.fulfillment.recordWebhook(context.principal, {
          fulfillmentOrderId: params.fulfillmentOrderId,
          ...body,
        }),
    }),
  ] as readonly RouteDefinition[];
}
