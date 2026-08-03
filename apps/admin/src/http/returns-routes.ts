import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const returnIdParams = z.object({ returnId: z.string().min(1) });
const createBody = z.object({
  orderRef: z.string().min(1),
  customerRef: z.string().min(1),
  items: z
    .array(
      z.object({
        orderItemRef: z.string().min(1),
        productRef: z.string().min(1),
        quantity: z.number().int().positive(),
        reason: z.string().min(1),
        disposition: z.enum(["restock", "discard", "refurbish", "return_to_vendor"]).optional(),
      }),
    )
    .min(1),
});
const decideBody = z.object({ approved: z.boolean(), actorRef: z.string().min(1).optional(), note: z.string().optional() });
const rmaBody = z.object({ rmaNumber: z.string().min(1).optional() });
const receiveBody = z.object({ callbackId: z.string().min(1).optional(), source: z.string().min(1).optional() });
const inspectBody = z.object({
  results: z
    .array(z.object({ itemRef: z.string().min(1), outcome: z.enum(["accepted", "rejected"]), note: z.string().optional() }))
    .min(1),
});
const advanceBody = z.object({ to: z.string().min(1) });
const resolveBody = z.object({
  outcome: z.enum(["refund", "replacement", "repair"]),
  amountMinor: z.number().int().positive().optional(),
  currency: z.string().length(3).optional(),
  note: z.string().optional(),
});

const rid = "/returns/:returnId";

/**
 * The v1 admin HTTP surface for Returns (Sprint 4.11): create an RMA, approve/reject, generate the RMA number,
 * receive the package (replay-safe warehouse callback), inspect items (idempotent), accept items, advance, and
 * decide the resolution (refund via the Payments port). Pure delegation to the returns facade — zod validates
 * the boundary, the facade authorizes + audits (AdminGuard). Returns owns the RMA lifecycle only; it captures
 * no refund, moves no stock, and modifies no order/shipment/fulfillment.
 */
export function returnsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/returns",
      version: 1,
      permission: "returns:create",
      idempotent: true,
      summary: "Create a return request (RMA) from an order's line references",
      schema: { body: createBody },
      handle: ({ body, context }) => admin.returns.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: `${rid}/decision`,
      version: 1,
      permission: "returns:approve",
      summary: "Approve or reject a return request",
      schema: { params: returnIdParams, body: decideBody },
      handle: ({ params, body, context }) =>
        admin.returns.decide(context.principal, { returnId: params.returnId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: `${rid}/rma`,
      version: 1,
      permission: "returns:rma",
      idempotent: true,
      summary: "Generate the RMA number",
      schema: { params: returnIdParams, body: rmaBody },
      handle: ({ params, body, context }) =>
        admin.returns.generateRma(context.principal, { returnId: params.returnId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: `${rid}/receive`,
      version: 1,
      permission: "returns:receive",
      summary: "Record the returned package as received (verified via Shipping; replay-safe)",
      schema: { params: returnIdParams, body: receiveBody },
      handle: ({ params, body, context }) =>
        admin.returns.receivePackage(context.principal, { returnId: params.returnId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: `${rid}/inspection`,
      version: 1,
      permission: "returns:inspect",
      idempotent: true,
      summary: "Record per-item inspection results and complete the inspection (idempotent)",
      schema: { params: returnIdParams, body: inspectBody },
      handle: ({ params, body, context }) =>
        admin.returns.inspect(context.principal, { returnId: params.returnId, results: body.results }),
    }),
    defineRoute({
      method: "POST",
      path: `${rid}/accept`,
      version: 1,
      permission: "returns:accept",
      idempotent: true,
      summary: "Accept inspected items (asks Inventory to restock via the port)",
      schema: { params: returnIdParams },
      handle: ({ params, context }) => admin.returns.accept(context.principal, { returnId: params.returnId }),
    }),
    defineRoute({
      method: "POST",
      path: `${rid}/transitions`,
      version: 1,
      permission: "returns:transition",
      summary: "Advance the return to an explicit, validated status (reject items / close)",
      schema: { params: returnIdParams, body: advanceBody },
      handle: ({ params, body, context }) =>
        admin.returns.advance(context.principal, { returnId: params.returnId, to: body.to }),
    }),
    defineRoute({
      method: "POST",
      path: `${rid}/resolution`,
      version: 1,
      permission: "returns:resolve",
      idempotent: true,
      summary: "Decide the resolution (refund via Payments port / replacement / repair)",
      schema: { params: returnIdParams, body: resolveBody },
      handle: ({ params, body, context }) =>
        admin.returns.resolve(context.principal, { returnId: params.returnId, ...body }),
    }),
  ] as readonly RouteDefinition[];
}
