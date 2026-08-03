import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";
import { analyticsRoutes } from "./analytics-routes";
import { cartRoutes } from "./cart-routes";
import { publicCatalogRoutes } from "./public-catalog-routes";
import { checkoutRoutes } from "./checkout-routes";
import { customer360Routes } from "./customer-360-routes";
import { financeRoutes } from "./finance-routes";
import { fulfillmentRoutes } from "./fulfillment-routes";
import { identityRoutes } from "./identity-routes";
import { automationRoutes } from "./automation-routes";
import { componentsRoutes } from "./components-routes";
import { contentRoutes } from "./content-routes";
import { couponsRoutes } from "./coupons-routes";
import { experienceRoutes } from "./experience-routes";
import { experimentationRoutes } from "./experimentation-routes";
import { featureFlagsRoutes } from "./feature-flags-routes";
import { featureRegistryRoutes } from "./feature-registry-routes";
import { inventoryRoutes } from "./inventory-routes";
import { licensingRoutes } from "./licensing-routes";
import { localizationRoutes } from "./localization-routes";
import { mediaLibraryRoutes } from "./media-library-routes";
import { pagesRoutes } from "./pages-routes";
import { platformConsoleRoutes } from "./platform-console-routes";
import { securityRoutes } from "./security-routes";
import { seoRoutes } from "./seo-routes";
import { tenancyRoutes } from "./tenancy-routes";
import { themeRoutes } from "./theme-routes";
import { loyaltyRoutes } from "./loyalty-routes";
import { notificationsRoutes } from "./notifications-routes";
import { reportingRoutes } from "./reporting-routes";
import { paymentsRoutes } from "./payments-routes";
import { pricingRoutes } from "./pricing-routes";
import { promotionsRoutes } from "./promotions-routes";
import { recommendationsRoutes } from "./recommendations-routes";
import { returnsRoutes } from "./returns-routes";
import { reviewsRoutes } from "./reviews-routes";
import { searchRoutes } from "./search-routes";
import { shippingRoutes } from "./shipping-routes";
import { wishlistRoutes } from "./wishlist-routes";

const placeOrderBody = z.object({
  customerRef: z.string().min(1),
  currency: z.string().length(3),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        name: z.string().min(1),
        unitPriceAmountMinor: z.number().int().positive(),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1),
  shippingAddress: z.object({
    line1: z.string().min(1),
    city: z.string().min(1),
    postalCode: z.string().min(1),
    country: z.string().min(1),
  }),
});

const variantBody = z.object({
  sku: z.string().min(1),
  priceAmountMinor: z.number().int().positive(),
  currency: z.string().length(3),
});

const createProductBody = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  variants: z.array(variantBody).min(1),
});

const updateProductBody = z.object({ name: z.string().min(1), slug: z.string().min(1) });
const schedulePublishBody = z.object({ scheduledAt: z.string().datetime() });
const addVariantBody = variantBody.extend({ selection: z.record(z.string(), z.string()).optional() });
const optionsBody = z.object({
  options: z.array(z.object({ name: z.string().min(1), values: z.array(z.string().min(1)).min(1) })),
});
const seoBody = z.object({
  title: z.string().optional(),
  description: z.string().optional(),
  canonicalUrl: z.string().optional(),
});
const setBrandBody = z.object({ brandId: z.string().min(1).nullable() });
const assignCategoriesBody = z.object({ categoryIds: z.array(z.string().min(1)) });
const attachMediaBody = z.object({ assetId: z.string().min(1) });
const reorderMediaBody = z.object({ orderedAssetIds: z.array(z.string().min(1)).min(1) });
const productMediaParams = z.object({ productId: z.string().min(1), assetId: z.string().min(1) });
const listProductsQuery = z.object({
  first: z.coerce.number().int().positive().optional(),
  after: z.string().optional(),
  last: z.coerce.number().int().positive().optional(),
  before: z.string().optional(),
});

const createBrandBody = z.object({
  name: z.string().min(1),
  slug: z.string().min(1),
  logoAssetId: z.string().min(1).optional(),
});
const updateBrandBody = z.object({
  name: z.string().min(1),
  slug: z.string().min(1),
  logoAssetId: z.string().min(1).nullable().optional(),
});

const createCategoryBody = z.object({
  name: z.string().min(1),
  slug: z.string().min(1),
  parentId: z.string().min(1).optional(),
});
const moveCategoryBody = z.object({ parentId: z.string().min(1).nullable().optional() });

const productIdParams = z.object({ productId: z.string().min(1) });
const variantIdParams = z.object({ productId: z.string().min(1), variantId: z.string().min(1) });
const brandIdParams = z.object({ brandId: z.string().min(1) });
const categoryIdParams = z.object({ categoryId: z.string().min(1) });
const orderIdParams = z.object({ orderId: z.string().min(1) });

const checkoutAddress = z.object({
  line1: z.string().min(1),
  city: z.string().min(1),
  postalCode: z.string().min(1),
  country: z.string().min(1),
});
const createOrderFromCheckoutBody = z.object({
  checkoutRef: z.string().min(1),
  customerRef: z.string().min(1),
  currency: z.string().length(3),
  items: z
    .array(
      z.object({
        productRef: z.string().min(1),
        name: z.string().min(1),
        unitPriceMinor: z.number().int().nonnegative(),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1),
  shippingAddress: checkoutAddress,
  billingAddress: checkoutAddress.optional(),
  totals: z
    .object({
      subtotalMinor: z.number().int().nonnegative(),
      taxMinor: z.number().int().nonnegative(),
      shippingMinor: z.number().int().nonnegative(),
      discountMinor: z.number().int().nonnegative(),
      grandTotalMinor: z.number().int().nonnegative(),
    })
    .optional(),
});
// Payment completion is never caller-asserted here (Sprint A1) — only via the dedicated /mark-paid
// action, which flows through the one authoritative `Order.completePayment` path.
const PAYMENT_COMPLETION_STATUSES = new Set(["paid", "payment_received"]);
const advanceOrderBody = z
  .object({
    to: z.string().min(1),
    paymentRef: z.string().min(1).optional(),
    fulfillmentRef: z.string().min(1).optional(),
  })
  .refine((body) => !PAYMENT_COMPLETION_STATUSES.has(body.to), {
    message: "Payment completion cannot be asserted via generic transitions — use POST /orders/:orderId/mark-paid",
    path: ["to"],
  });
const markOrderPaidBody = z.object({ paymentRef: z.string().min(1) });

/**
 * The v1 admin HTTP surface: pure delegation to the admin facade controllers — zod validates the
 * boundary, the facade authorizes + audits (AdminGuard), the contexts own all behavior and
 * presentation. Zero business logic here, by construction. Catalog (Sprint 1) exposes the product
 * publishing workflow, variant matrix, brand + category management as admin-only routes.
 * NOTE: `PlaceOrder` remains an internal/admin operation — the storefront tier must never map
 * price-bearing inputs directly (doc 22 / hardening P0-4 rule).
 */
export function adminRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    // ---- catalog: products ----
    defineRoute({
      method: "POST",
      path: "/products",
      version: 1,
      permission: "products:create",
      idempotent: true,
      summary: "Create a product",
      schema: { body: createProductBody },
      handle: ({ body, context }) => admin.products.createProduct(context.principal, body),
    }),
    defineRoute({
      method: "PATCH",
      path: "/products/:productId",
      version: 1,
      permission: "products:update",
      summary: "Update a product's name/slug",
      schema: { params: productIdParams, body: updateProductBody },
      handle: ({ params, body, context }) =>
        admin.products.updateProduct(context.principal, { productId: params.productId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/products/:productId/publish",
      version: 1,
      permission: "products:publish",
      idempotent: true,
      summary: "Publish a product",
      schema: { params: productIdParams },
      handle: ({ params, context }) =>
        admin.products.publishProduct(context.principal, { productId: params.productId }),
    }),
    defineRoute({
      method: "POST",
      path: "/products/:productId/schedule",
      version: 1,
      permission: "products:publish",
      idempotent: true,
      summary: "Schedule a product to publish",
      schema: { params: productIdParams, body: schedulePublishBody },
      handle: ({ params, body, context }) =>
        admin.products.schedulePublishProduct(context.principal, {
          productId: params.productId,
          scheduledAt: body.scheduledAt,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/products/:productId/unpublish",
      version: 1,
      permission: "products:publish",
      idempotent: true,
      summary: "Unpublish a product (back to draft)",
      schema: { params: productIdParams },
      handle: ({ params, context }) =>
        admin.products.unpublishProduct(context.principal, { productId: params.productId }),
    }),
    defineRoute({
      method: "POST",
      path: "/products/:productId/archive",
      version: 1,
      permission: "products:archive",
      idempotent: true,
      summary: "Archive a product",
      schema: { params: productIdParams },
      handle: ({ params, context }) =>
        admin.products.archiveProduct(context.principal, { productId: params.productId }),
    }),
    defineRoute({
      method: "POST",
      path: "/products/:productId/variants",
      version: 1,
      permission: "products:update",
      idempotent: true,
      summary: "Add a variant to a product",
      schema: { params: productIdParams, body: addVariantBody },
      handle: ({ params, body, context }) =>
        admin.products.addVariant(context.principal, { productId: params.productId, ...body }),
    }),
    defineRoute({
      method: "DELETE",
      path: "/products/:productId/variants/:variantId",
      version: 1,
      permission: "products:update",
      summary: "Remove a variant from a product",
      schema: { params: variantIdParams },
      handle: ({ params, context }) =>
        admin.products.removeVariant(context.principal, {
          productId: params.productId,
          variantId: params.variantId,
        }),
    }),
    defineRoute({
      method: "PUT",
      path: "/products/:productId/options",
      version: 1,
      permission: "products:update",
      summary: "Declare a product's variant options",
      schema: { params: productIdParams, body: optionsBody },
      handle: ({ params, body, context }) =>
        admin.products.setProductOptions(context.principal, {
          productId: params.productId,
          options: body.options,
        }),
    }),
    defineRoute({
      method: "PUT",
      path: "/products/:productId/seo",
      version: 1,
      permission: "products:update",
      summary: "Set a product's SEO metadata",
      schema: { params: productIdParams, body: seoBody },
      handle: ({ params, body, context }) =>
        admin.products.setProductSeo(context.principal, { productId: params.productId, ...body }),
    }),
    defineRoute({
      method: "PUT",
      path: "/products/:productId/brand",
      version: 1,
      permission: "products:update",
      summary: "Assign or clear a product's brand",
      schema: { params: productIdParams, body: setBrandBody },
      handle: ({ params, body, context }) =>
        admin.products.setProductBrand(context.principal, {
          productId: params.productId,
          brandId: body.brandId,
        }),
    }),
    defineRoute({
      method: "PUT",
      path: "/products/:productId/categories",
      version: 1,
      permission: "products:update",
      summary: "Assign a product's categories",
      schema: { params: productIdParams, body: assignCategoriesBody },
      handle: ({ params, body, context }) =>
        admin.products.assignCategories(context.principal, {
          productId: params.productId,
          categoryIds: body.categoryIds,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/products/:productId/media",
      version: 1,
      permission: "products:update",
      idempotent: true,
      summary: "Attach a media asset to a product's gallery",
      schema: { params: productIdParams, body: attachMediaBody },
      handle: ({ params, body, context }) =>
        admin.products.attachMedia(context.principal, {
          productId: params.productId,
          assetId: body.assetId,
        }),
    }),
    defineRoute({
      method: "DELETE",
      path: "/products/:productId/media/:assetId",
      version: 1,
      permission: "products:update",
      summary: "Detach a media asset from a product's gallery",
      schema: { params: productMediaParams },
      handle: ({ params, context }) =>
        admin.products.detachMedia(context.principal, {
          productId: params.productId,
          assetId: params.assetId,
        }),
    }),
    defineRoute({
      method: "PUT",
      path: "/products/:productId/media",
      version: 1,
      permission: "products:update",
      summary: "Reorder a product's media gallery",
      schema: { params: productIdParams, body: reorderMediaBody },
      handle: ({ params, body, context }) =>
        admin.products.reorderMedia(context.principal, {
          productId: params.productId,
          orderedAssetIds: body.orderedAssetIds,
        }),
    }),

    defineRoute({
      method: "GET",
      path: "/products",
      version: 1,
      permission: "products:read",
      summary: "List products (cursor pagination)",
      schema: { querystring: listProductsQuery },
      handle: ({ query, context }) => admin.products.listProducts(context.principal, { page: query }),
    }),

    // ---- catalog: brands ----
    defineRoute({
      method: "POST",
      path: "/brands",
      version: 1,
      permission: "brands:create",
      idempotent: true,
      summary: "Create a brand",
      schema: { body: createBrandBody },
      handle: ({ body, context }) => admin.products.createBrand(context.principal, body),
    }),
    defineRoute({
      method: "PATCH",
      path: "/brands/:brandId",
      version: 1,
      permission: "brands:update",
      summary: "Update a brand",
      schema: { params: brandIdParams, body: updateBrandBody },
      handle: ({ params, body, context }) =>
        admin.products.updateBrand(context.principal, { brandId: params.brandId, ...body }),
    }),

    // ---- catalog: categories ----
    defineRoute({
      method: "POST",
      path: "/categories",
      version: 1,
      permission: "categories:create",
      idempotent: true,
      summary: "Create a category",
      schema: { body: createCategoryBody },
      handle: ({ body, context }) => admin.products.createCategory(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/categories/:categoryId/move",
      version: 1,
      permission: "categories:update",
      summary: "Move a category within the hierarchy",
      schema: { params: categoryIdParams, body: moveCategoryBody },
      handle: ({ params, body, context }) =>
        admin.products.moveCategory(context.principal, {
          categoryId: params.categoryId,
          parentId: body.parentId ?? null,
        }),
    }),
    defineRoute({
      method: "GET",
      path: "/categories",
      version: 1,
      permission: "categories:read",
      summary: "List categories (cursor pagination)",
      schema: { querystring: listProductsQuery },
      handle: ({ query, context }) => admin.products.listCategories(context.principal, { page: query }),
    }),

    // ---- catalog: collections ----
    defineRoute({
      method: "GET",
      path: "/collections",
      version: 1,
      permission: "collections:read",
      summary: "List collections (cursor pagination)",
      schema: { querystring: listProductsQuery },
      handle: ({ query, context }) => admin.products.listCollections(context.principal, { page: query }),
    }),

    // ---- orders ----
    defineRoute({
      method: "POST",
      path: "/orders",
      version: 1,
      permission: "orders:place",
      idempotent: true,
      summary: "Place an order (backoffice)",
      schema: { body: placeOrderBody },
      handle: ({ body, context }) => admin.orders.placeOrder(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/orders/:orderId/refund",
      version: 1,
      permission: "orders:refund",
      idempotent: true,
      summary: "Refund an order",
      schema: { params: orderIdParams },
      handle: ({ params, context }) =>
        admin.orders.refundOrder(context.principal, { orderId: params.orderId }),
    }),
    defineRoute({
      method: "POST",
      path: "/orders/from-checkout",
      version: 1,
      permission: "orders:create",
      idempotent: true,
      summary: "Create an order from a checkout purchase snapshot",
      schema: { body: createOrderFromCheckoutBody },
      handle: ({ body, context }) => admin.orders.createFromCheckout(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/orders/:orderId/transitions",
      version: 1,
      permission: "orders:transition",
      summary: "Advance an order to an explicit, validated lifecycle status (payment completion excluded — see /mark-paid)",
      schema: { params: orderIdParams, body: advanceOrderBody },
      handle: ({ params, body, context }) =>
        admin.orders.advanceOrder(context.principal, { orderId: params.orderId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/orders/:orderId/mark-paid",
      version: 1,
      permission: "orders:mark_paid",
      idempotent: true,
      summary: "Mark an order paid (the one authoritative payment-completion path — legacy and checkout/saga orders alike)",
      schema: { params: orderIdParams, body: markOrderPaidBody },
      handle: ({ params, body, context }) =>
        admin.orders.markOrderPaid(context.principal, { orderId: params.orderId, paymentRef: body.paymentRef }),
    }),
    defineRoute({
      method: "POST",
      path: "/orders/:orderId/request-payment",
      version: 1,
      permission: "orders:request_payment",
      idempotent: true,
      summary: "Request payment capture (Payments owns capture)",
      schema: { params: orderIdParams },
      handle: ({ params, context }) =>
        admin.orders.requestPayment(context.principal, { orderId: params.orderId }),
    }),
    defineRoute({
      method: "POST",
      path: "/orders/:orderId/request-fulfillment",
      version: 1,
      permission: "orders:request_fulfillment",
      idempotent: true,
      summary: "Request fulfillment (Inventory commits stock, Shipping executes)",
      schema: { params: orderIdParams },
      handle: ({ params, context }) =>
        admin.orders.requestFulfillment(context.principal, { orderId: params.orderId }),
    }),

    // ---- identity access: users, organizations, memberships (Sprint 4.1) ----
    ...identityRoutes(admin),

    // ---- inventory: stock operations + warehouse registry (Sprint 4.3) ----
    ...inventoryRoutes(admin),

    // ---- pricing: price lists, prices, tax classes, pricing rules (Sprint 4.4) ----
    ...pricingRoutes(admin),

    // ---- cart: guest/customer carts, items, merge, lifecycle (Sprint 4.5) ----
    ...cartRoutes(admin),

    // ---- checkout: orchestration (addresses, selections, snapshots, totals, hand-off) (Sprint 4.6) ----
    ...checkoutRoutes(admin),

    // ---- payments: intent lifecycle, capture/refund, webhooks (Sprint 4.8) ----
    ...paymentsRoutes(admin),

    // ---- fulfillment: lifecycle, reservation request, shipments, carrier webhooks (Sprint 4.9) ----
    ...fulfillmentRoutes(admin),

    // ---- shipping: carrier shipment lifecycle, labels, tracking, carrier webhooks (Sprint 4.10) ----
    ...shippingRoutes(admin),

    // ---- returns: RMA lifecycle, inspection, resolution decisions, warehouse callbacks (Sprint 4.11) ----
    ...returnsRoutes(admin),

    // ---- notifications: delivery lifecycle, channels/templates, retry, provider callbacks (Sprint 4.12) ----
    ...notificationsRoutes(admin),

    // ---- commerce growth (Sprint 5.1): promotions, coupons, loyalty, wishlist ----
    ...promotionsRoutes(admin),
    ...couponsRoutes(admin),
    ...loyaltyRoutes(admin),
    ...wishlistRoutes(admin),

    // ---- customer experience (Sprint 5.2): reviews, search, recommendations ----
    ...reviewsRoutes(admin),
    ...searchRoutes(admin),
    ...recommendationsRoutes(admin),

    // ---- platform intelligence & operations (Sprint 5.3): reporting, feature flags, experimentation, automation ----
    ...reportingRoutes(admin),
    ...featureFlagsRoutes(admin),
    ...experimentationRoutes(admin),
    ...automationRoutes(admin),

    // ---- experience platform (Sprint 5.4): content, localization, media, seo, components, theme, experience, pages ----
    ...contentRoutes(admin),
    ...localizationRoutes(admin),
    ...mediaLibraryRoutes(admin),
    ...seoRoutes(admin),
    ...componentsRoutes(admin),
    ...themeRoutes(admin),
    ...experienceRoutes(admin),
    ...pagesRoutes(admin),

    // ---- saas foundation (Sprint 5.5): tenancy, licensing & plans, subscriptions, billing, usage ----
    ...tenancyRoutes(admin),
    ...licensingRoutes(admin),
    ...platformConsoleRoutes(admin),

    // ---- finance (ADR-0024) ----
    ...financeRoutes(admin),

    // ---- customer-360 (Phases 6.2/6.3, read-only, Phase 8.1) ----
    ...customer360Routes(admin),

    // ---- analytics semantic-layer catalog (D-064, read-only, Phase 9 hardening) ----
    ...analyticsRoutes(admin),

    // ---- public storefront reads (unauthenticated, Phase 9 hardening) ----
    ...publicCatalogRoutes(admin),

    // ---- feature registry (P1.1 Control Plane, read-only, Phase 8.1) ----
    ...featureRegistryRoutes(admin),

    // ---- security platform console read models (ADR-0023, read-only, Phase 8.1) ----
    ...securityRoutes(admin),
  ] as readonly RouteDefinition[];
}
