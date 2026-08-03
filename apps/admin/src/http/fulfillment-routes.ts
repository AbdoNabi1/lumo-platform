import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const fulfillmentIdParams = z.object({ fulfillmentId: z.string().min(1) });
const createBody = z.object({
  orderRef: z.string().min(1),
  items: z.array(z.object({ productRef: z.string().min(1), quantity: z.number().int().positive() })).min(1),
});
const advanceBody = z.object({ to: z.string().min(1) });
const shipmentBody = z.object({
  destination: z.object({ country: z.string().min(1), postalCode: z.string().min(1) }),
  packages: z
    .array(
      z.object({
        reference: z.string().min(1),
        itemRefs: z.array(z.string().min(1)),
        weightGrams: z.number().int().positive().optional(),
      }),
    )
    .min(1),
});
const webhookBody = z.object({
  carrier: z.string().min(1),
  webhookEventId: z.string().min(1),
  kind: z.string().min(1),
});

const fid = "/fulfillments/:fulfillmentId";

/**
 * The v1 admin HTTP surface for Fulfillment (Sprint 4.9): create a fulfillment, advance its lifecycle,
 * request an Inventory reservation (reference only), create a shipment via the carrier port, and record a
 * carrier webhook (replay-safe). Pure delegation to the fulfillment facade — zod validates the boundary, the
 * facade authorizes + audits (AdminGuard). Fulfillment owns the fulfillment/shipment lifecycle only; it
 * reserves/modifies no stock, modifies no order, captures no payment, and calculates no price/tax/shipping.
 */
export function fulfillmentRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/fulfillments",
      version: 1,
      permission: "fulfillment:create",
      idempotent: true,
      summary: "Create a fulfillment from an order's line snapshots",
      schema: { body: createBody },
      handle: ({ body, context }) => admin.fulfillment.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: `${fid}/transitions`,
      version: 1,
      permission: "fulfillment:transition",
      summary: "Advance the fulfillment to an explicit, validated status (picking/packing/delivery/…)",
      schema: { params: fulfillmentIdParams, body: advanceBody },
      handle: ({ params, body, context }) =>
        admin.fulfillment.advance(context.principal, { fulfillmentId: params.fulfillmentId, to: body.to }),
    }),
    defineRoute({
      method: "POST",
      path: `${fid}/reserve`,
      version: 1,
      permission: "fulfillment:reserve",
      idempotent: true,
      summary: "Ask Inventory to reserve stock via the port (Fulfillment reserves nothing itself)",
      schema: { params: fulfillmentIdParams },
      handle: ({ params, context }) =>
        admin.fulfillment.reserve(context.principal, { fulfillmentId: params.fulfillmentId }),
    }),
    defineRoute({
      method: "POST",
      path: `${fid}/shipments`,
      version: 1,
      permission: "fulfillment:ship",
      idempotent: true,
      summary: "Create a shipment via the carrier port (provider-agnostic) and assign tracking",
      schema: { params: fulfillmentIdParams, body: shipmentBody },
      handle: ({ params, body, context }) =>
        admin.fulfillment.createShipmentAction(context.principal, { fulfillmentId: params.fulfillmentId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: `${fid}/webhook`,
      version: 1,
      permission: "fulfillment:webhook",
      summary: "Record a carrier webhook (replay-safe / idempotent)",
      schema: { params: fulfillmentIdParams, body: webhookBody },
      handle: ({ params, body, context }) =>
        admin.fulfillment.webhook(context.principal, { fulfillmentId: params.fulfillmentId, ...body }),
    }),
  ] as readonly RouteDefinition[];
}
