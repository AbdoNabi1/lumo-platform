import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const shipmentIdParams = z.object({ shipmentId: z.string().min(1) });
const createBody = z.object({
  fulfillmentRef: z.string().min(1),
  orderRef: z.string().min(1),
  carrier: z.string().min(1),
  service: z.string().min(1),
  packages: z
    .array(
      z.object({
        reference: z.string().min(1),
        itemRefs: z.array(z.string().min(1)),
        weightGrams: z.number().int().nonnegative().optional(),
      }),
    )
    .min(1),
});
const advanceBody = z.object({ to: z.string().min(1) });
const labelBody = z.object({
  destination: z.object({ country: z.string().min(1), postalCode: z.string().min(1) }).optional(),
});
const trackBody = z.object({
  code: z.string().min(1),
  description: z.string().optional(),
  location: z.string().optional(),
  occurredAt: z.string().datetime().optional(),
});
const webhookBody = z.object({
  carrier: z.string().min(1),
  webhookEventId: z.string().min(1),
  kind: z.string().min(1),
  description: z.string().optional(),
  location: z.string().optional(),
});

const sid = "/shipments/:shipmentId";

/**
 * The v1 admin HTTP surface for Shipping (Sprint 4.10): create a carrier shipment, advance its lifecycle, buy
 * and void a label via the carrier port, push a tracking update, retry a recoverable shipment, and record a
 * carrier webhook (replay-safe). Pure delegation to the shipping facade — zod validates the boundary, the
 * facade authorizes + audits (AdminGuard). Shipping owns the carrier shipment lifecycle only; it modifies no
 * order/fulfillment, moves no stock, captures no payment, and calculates no price/tax/checkout total.
 */
export function shippingRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/shipments",
      version: 1,
      permission: "shipping:create",
      idempotent: true,
      summary: "Create a carrier shipment from a fulfillment's package snapshots",
      schema: { body: createBody },
      handle: ({ body, context }) => admin.shipping.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/transitions`,
      version: 1,
      permission: "shipping:transition",
      summary: "Advance the shipment to an explicit, validated status (carrier/transit/delivery/…)",
      schema: { params: shipmentIdParams, body: advanceBody },
      handle: ({ params, body, context }) =>
        admin.shipping.advance(context.principal, { shipmentId: params.shipmentId, to: body.to }),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/label`,
      version: 1,
      permission: "shipping:label",
      idempotent: true,
      summary: "Buy a shipping label via the carrier port (provider-agnostic) and assign tracking",
      schema: { params: shipmentIdParams, body: labelBody },
      handle: ({ params, body, context }) =>
        admin.shipping.createLabel(context.principal, { shipmentId: params.shipmentId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/label/void`,
      version: 1,
      permission: "shipping:void_label",
      idempotent: true,
      summary: "Void the carrier label (provider-agnostic, retry-safe)",
      schema: { params: shipmentIdParams },
      handle: ({ params, context }) => admin.shipping.voidLabel(context.principal, { shipmentId: params.shipmentId }),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/tracking`,
      version: 1,
      permission: "shipping:track",
      summary: "Append a carrier tracking scan to the shipment's history",
      schema: { params: shipmentIdParams, body: trackBody },
      handle: ({ params, body, context }) =>
        admin.shipping.track(context.principal, { shipmentId: params.shipmentId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/retry`,
      version: 1,
      permission: "shipping:retry",
      idempotent: true,
      summary: "Retry a recoverable shipment (carrier_rejected / delivery_failed / exception)",
      schema: { params: shipmentIdParams },
      handle: ({ params, context }) => admin.shipping.retry(context.principal, { shipmentId: params.shipmentId }),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/webhook`,
      version: 1,
      permission: "shipping:webhook",
      summary: "Record a carrier webhook (replay-safe / idempotent)",
      schema: { params: shipmentIdParams, body: webhookBody },
      handle: ({ params, body, context }) =>
        admin.shipping.webhook(context.principal, { shipmentId: params.shipmentId, ...body }),
    }),
  ] as readonly RouteDefinition[];
}
