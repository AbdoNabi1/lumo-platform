import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createPriceListBody = z.object({ name: z.string().min(1), currency: z.string().length(3) });
const priceListIdParams = z.object({ priceListId: z.string().min(1) });
const priceIdParams = z.object({ priceId: z.string().min(1) });

const createPriceBody = z.object({
  priceListId: z.string().min(1),
  productId: z.string().min(1),
  amountMinor: z.number().int().nonnegative(),
  currency: z.string().length(3),
  compareAtMinor: z.number().int().nonnegative().optional(),
  costMinor: z.number().int().nonnegative().optional(),
  effectiveFrom: z.string().datetime().optional(),
  effectiveTo: z.string().datetime().optional(),
  taxClassRef: z.string().min(1).optional(),
});
const changePriceBody = z.object({
  amountMinor: z.number().int().nonnegative(),
  currency: z.string().length(3),
  compareAtMinor: z.number().int().nonnegative().optional(),
  costMinor: z.number().int().nonnegative().optional(),
});
const createTaxClassBody = z.object({ code: z.string().min(1), name: z.string().min(1) });
const createPricingRuleBody = z.object({
  priceListId: z.string().min(1),
  kind: z.enum(["percentage", "fixed_amount"]),
  value: z.number().int().nonnegative(),
  priority: z.number().int().nonnegative().optional(),
});
const listPricesQuery = z.object({
  first: z.coerce.number().int().positive().optional(),
  after: z.string().optional(),
  last: z.coerce.number().int().positive().optional(),
  before: z.string().optional(),
});

/**
 * The v1 admin HTTP surface for Pricing (Sprint 4.4): price lists, prices (base/compare-at/cost, effective
 * window, publication), tax-class classifications and pricing rules. Pure delegation to the pricing facade —
 * zod validates the boundary, the facade authorizes + audits (AdminGuard). No checkout totals/promotions here.
 */
export function pricingRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/price-lists",
      version: 1,
      permission: "pricing:create_price_list",
      idempotent: true,
      summary: "Create a price list",
      schema: { body: createPriceListBody },
      handle: ({ body, context }) => admin.pricing.createPriceList(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/price-lists/:priceListId/activate",
      version: 1,
      permission: "pricing:activate_price_list",
      idempotent: true,
      summary: "Activate a price list",
      schema: { params: priceListIdParams },
      handle: ({ params, context }) =>
        admin.pricing.activatePriceList(context.principal, { priceListId: params.priceListId }),
    }),
    defineRoute({
      method: "POST",
      path: "/prices",
      version: 1,
      permission: "pricing:create_price",
      idempotent: true,
      summary: "Create a price (base + optional compare-at/cost, effective window, tax class)",
      schema: { body: createPriceBody },
      handle: ({ body, context }) => admin.pricing.createPrice(context.principal, body),
    }),
    defineRoute({
      method: "PATCH",
      path: "/prices/:priceId",
      version: 1,
      permission: "pricing:change_price",
      summary: "Change a price's amount (and optional compare-at/cost)",
      schema: { params: priceIdParams, body: changePriceBody },
      handle: ({ params, body, context }) =>
        admin.pricing.changePrice(context.principal, { priceId: params.priceId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/prices/:priceId/publish",
      version: 1,
      permission: "pricing:publish_price",
      idempotent: true,
      summary: "Publish a price (draft → published)",
      schema: { params: priceIdParams },
      handle: ({ params, context }) =>
        admin.pricing.publishPrice(context.principal, { priceId: params.priceId }),
    }),
    defineRoute({
      method: "GET",
      path: "/prices",
      version: 1,
      permission: "pricing:read",
      summary: "List prices (cursor pagination)",
      schema: { querystring: listPricesQuery },
      handle: ({ query, context }) => admin.pricing.listPrices(context.principal, { page: query }),
    }),
    defineRoute({
      method: "POST",
      path: "/tax-classes",
      version: 1,
      permission: "pricing:create_tax_class",
      idempotent: true,
      summary: "Create a tax-class classification",
      schema: { body: createTaxClassBody },
      handle: ({ body, context }) => admin.pricing.createTaxClass(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/pricing-rules",
      version: 1,
      permission: "pricing:create_rule",
      idempotent: true,
      summary: "Create a pricing rule (list-price adjustment)",
      schema: { body: createPricingRuleBody },
      handle: ({ body, context }) => admin.pricing.createPricingRule(context.principal, body),
    }),
  ] as readonly RouteDefinition[];
}
