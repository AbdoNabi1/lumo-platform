import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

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

const createProductBody = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  variants: z
    .array(
      z.object({
        sku: z.string().min(1),
        priceAmountMinor: z.number().int().positive(),
        currency: z.string().length(3),
      }),
    )
    .min(1),
});

const orderIdParams = z.object({ orderId: z.string().min(1) });

// -- Finance (Sprint 3.1, ADR-0024) -------------------------------------------------------------

const createAccountBody = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(["asset", "liability", "equity", "revenue", "expense"]),
});
const createCostCenterBody = z.object({ code: z.string().min(1), name: z.string().min(1) });
const createExpenseCategoryBody = z.object({
  name: z.string().min(1),
  costCenterRef: z.string().min(1).optional(),
});
const defineTaxProfileBody = z.object({
  jurisdiction: z.string().min(1),
  basisPointsPerRate: z.array(z.number().int().min(0).max(10_000)),
});
const setProductCostBody = z.object({
  productRef: z.string().min(1),
  currency: z.string().length(3),
  components: z.array(
    z.object({
      type: z.enum(["unit_cost", "freight", "duty", "handling", "other"]),
      amountMinor: z.number().int().min(0),
    }),
  ),
  effectiveAt: z.coerce.date(),
});
const openFiscalPeriodBody = z.object({ startDate: z.coerce.date(), endDate: z.coerce.date() });
const fiscalPeriodIdParams = z.object({ periodId: z.string().min(1) });
const setExchangeRateBody = z.object({
  baseCurrency: z.string().length(3),
  quoteCurrency: z.string().length(3),
  rate: z.number().positive(),
  effectiveAt: z.coerce.date(),
});
const recordExpenseBody = z.object({
  costCenterRef: z.string().min(1),
  categoryRef: z.string().min(1),
  amountMinor: z.number().int().min(0),
  currency: z.string().length(3),
  description: z.string().min(1),
  incurredAt: z.coerce.date(),
});
const createBudgetBody = z.object({
  costCenterRef: z.string().min(1),
  period: z.string().min(1),
  amountMinor: z.number().int().min(0),
  currency: z.string().length(3),
});
const budgetIdParams = z.object({ budgetId: z.string().min(1) });
const reviseBudgetBody = z.object({ amountMinor: z.number().int().min(0) });
const recordManualAdjustmentBody = z.object({
  sourceRef: z.string().min(1),
  debitAccountRef: z.string().min(1),
  creditAccountRef: z.string().min(1),
  amountMinor: z.number().int().min(0),
  currency: z.string().length(3),
  memo: z.string().optional(),
});
const generateForecastBody = z.object({
  figure: z.string().min(1),
  currency: z.string().length(3),
  horizonPeriods: z.number().int().positive(),
});
const periodRangeQuery = z.object({
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  currency: z.string().length(3),
});
const readModelParams = z.object({ model: z.string().min(1), key: z.string().min(1) });
const readModelListParams = z.object({ model: z.string().min(1) });
const readModelQuery = z.object({
  dimension: z.string().min(1).optional(),
  periodKey: z.string().min(1).optional(),
  sort: z.string().min(1).optional(),
  order: z.enum(["asc", "desc"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().min(1).optional(),
});

// -- Access: Users/Organizations/Memberships (Sprint 4.1, Option A) ----------------------------

const createUserBody = z.object({
  tenantId: z.string().min(1),
  email: z.string().min(1),
  name: z.string().min(1),
});
const userIdParams = z.object({ userId: z.string().min(1) });
const renameUserBody = z.object({ tenantId: z.string().min(1), name: z.string().min(1) });
const tenantScopedBody = z.object({ tenantId: z.string().min(1) });
const createOrganizationBody = z.object({
  tenantId: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
});
const organizationIdParams = z.object({ organizationId: z.string().min(1) });
const addMembershipBody = z.object({
  tenantId: z.string().min(1),
  userId: z.string().min(1),
  organizationId: z.string().min(1),
  roleName: z.string().min(1),
});
const membershipIdParams = z.object({ membershipId: z.string().min(1) });
const changeMembershipRoleBody = z.object({
  tenantId: z.string().min(1),
  roleName: z.string().min(1),
});

/**
 * The v1 admin HTTP surface (Sprint 2.6): pure delegation to the existing admin facade
 * controllers — zod validates the boundary, the facade authorizes + audits (AdminGuard), the
 * contexts own all behavior and presentation. Zero business logic here, by construction.
 * NOTE: `PlaceOrder` remains an internal/admin operation — the storefront tier must never map
 * price-bearing inputs directly (doc 22 / hardening P0-4 rule).
 */
export function adminRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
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
      path: "/finance/accounts",
      version: 1,
      permission: "finance:manage",
      idempotent: true,
      summary: "Create a chart-of-accounts entry",
      schema: { body: createAccountBody },
      handle: ({ body, context }) => admin.finance.createAccount(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/finance/cost-centers",
      version: 1,
      permission: "finance:manage",
      idempotent: true,
      summary: "Create a cost center",
      schema: { body: createCostCenterBody },
      handle: ({ body, context }) => admin.finance.createCostCenter(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/finance/expense-categories",
      version: 1,
      permission: "finance:manage",
      idempotent: true,
      summary: "Create an expense category",
      schema: { body: createExpenseCategoryBody },
      handle: ({ body, context }) => admin.finance.createExpenseCategory(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/finance/tax-profiles",
      version: 1,
      permission: "finance:manage",
      idempotent: true,
      summary: "Define a jurisdiction's tax profile",
      schema: { body: defineTaxProfileBody },
      handle: ({ body, context }) => admin.finance.defineTaxProfile(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/finance/product-costs",
      version: 1,
      permission: "finance:manage",
      idempotent: true,
      summary: "Record an effective-dated product cost snapshot",
      schema: { body: setProductCostBody },
      handle: ({ body, context }) => admin.finance.setProductCost(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/finance/fiscal-periods",
      version: 1,
      permission: "finance:manage",
      idempotent: true,
      summary: "Open a fiscal period",
      schema: { body: openFiscalPeriodBody },
      handle: ({ body, context }) => admin.finance.openFiscalPeriod(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/finance/fiscal-periods/:periodId/close",
      version: 1,
      permission: "finance:manage",
      idempotent: true,
      summary: "Close a fiscal period (step-up)",
      schema: { params: fiscalPeriodIdParams },
      handle: ({ params, context }) =>
        admin.finance.closeFiscalPeriod(context.principal, { periodId: params.periodId }),
    }),
    defineRoute({
      method: "POST",
      path: "/finance/exchange-rates",
      version: 1,
      permission: "finance:manage",
      idempotent: true,
      summary: "Set a new historical exchange rate (step-up)",
      schema: { body: setExchangeRateBody },
      handle: ({ body, context }) => admin.finance.setExchangeRate(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/finance/expenses",
      version: 1,
      permission: "finance:manage",
      idempotent: true,
      summary: "Record a merchant expense",
      schema: { body: recordExpenseBody },
      handle: ({ body, context }) => admin.finance.recordExpense(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/finance/budgets",
      version: 1,
      permission: "finance:manage",
      idempotent: true,
      summary: "Create a budget",
      schema: { body: createBudgetBody },
      handle: ({ body, context }) => admin.finance.createBudget(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/finance/budgets/:budgetId/revise",
      version: 1,
      permission: "finance:manage",
      idempotent: true,
      summary: "Revise a budget's amount",
      schema: { params: budgetIdParams, body: reviseBudgetBody },
      handle: ({ params, body, context }) =>
        admin.finance.reviseBudget(context.principal, { budgetId: params.budgetId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/finance/manual-adjustments",
      version: 1,
      permission: "finance:manage",
      idempotent: true,
      summary: "Post a manual balanced adjustment journal (step-up)",
      schema: { body: recordManualAdjustmentBody },
      handle: ({ body, context }) => admin.finance.recordManualAdjustment(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/finance/forecasts",
      version: 1,
      permission: "finance:read",
      idempotent: false,
      summary: "Generate an AI forecast proposal (proposes-only)",
      schema: { body: generateForecastBody },
      handle: ({ body, context }) => admin.finance.generateForecast(context.principal, body),
    }),
    defineRoute({
      method: "GET",
      path: "/finance/trial-balance",
      version: 1,
      permission: "finance:read",
      summary: "Trial balance for a period",
      schema: { querystring: periodRangeQuery },
      handle: ({ query, context }) => admin.finance.trialBalance(context.principal, query),
    }),
    defineRoute({
      method: "GET",
      path: "/finance/income-statement",
      version: 1,
      permission: "finance:read",
      summary: "Income statement for a period",
      schema: { querystring: periodRangeQuery },
      handle: ({ query, context }) => admin.finance.incomeStatement(context.principal, query),
    }),
    defineRoute({
      method: "GET",
      path: "/finance/balance-sheet",
      version: 1,
      permission: "finance:read",
      summary: "Balance sheet as of a period end",
      schema: { querystring: periodRangeQuery },
      handle: ({ query, context }) => admin.finance.balanceSheet(context.principal, query),
    }),
    defineRoute({
      method: "GET",
      path: "/finance/read-models/:model/:key",
      version: 1,
      permission: "finance:read",
      summary: "A single projected Finance read-model row",
      schema: { params: readModelParams },
      handle: ({ params, context }) => admin.finance.getReadModel(context.principal, params),
    }),
    defineRoute({
      method: "GET",
      path: "/finance/read-models/:model",
      version: 1,
      permission: "finance:read",
      summary:
        "Paginated rows for a Finance read model (dimension/periodKey filter, sort, cursor; limit <= 200)",
      schema: { params: readModelListParams, querystring: readModelQuery },
      handle: ({ params, query, context }) =>
        admin.finance.queryReadModel(context.principal, { model: params.model, ...query }),
    }),
    defineRoute({
      method: "POST",
      path: "/users",
      version: 1,
      permission: "users:create",
      idempotent: true,
      summary: "Create a user",
      schema: { body: createUserBody },
      handle: ({ body, context }) => admin.access.createUser(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/users/:userId",
      version: 1,
      permission: "users:rename",
      idempotent: true,
      summary: "Rename a user",
      schema: { params: userIdParams, body: renameUserBody },
      handle: ({ params, body, context }) =>
        admin.access.renameUser(context.principal, { userId: params.userId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/users/:userId/deactivate",
      version: 1,
      permission: "users:deactivate",
      idempotent: true,
      summary: "Deactivate a user",
      schema: { params: userIdParams, body: tenantScopedBody },
      handle: ({ params, body, context }) =>
        admin.access.deactivateUser(context.principal, { userId: params.userId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/organizations",
      version: 1,
      permission: "organizations:create",
      idempotent: true,
      summary: "Create an organization",
      schema: { body: createOrganizationBody },
      handle: ({ body, context }) => admin.access.createOrganization(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/organizations/:organizationId/archive",
      version: 1,
      permission: "organizations:archive",
      idempotent: true,
      summary: "Archive an organization",
      schema: { params: organizationIdParams, body: tenantScopedBody },
      handle: ({ params, body, context }) =>
        admin.access.archiveOrganization(context.principal, {
          organizationId: params.organizationId,
          ...body,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/memberships",
      version: 1,
      permission: "memberships:add",
      idempotent: true,
      summary: "Add a user to an organization with a role",
      schema: { body: addMembershipBody },
      handle: ({ body, context }) => admin.access.addMembership(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/memberships/:membershipId/role",
      version: 1,
      permission: "memberships:change_role",
      idempotent: true,
      summary: "Change a membership's role",
      schema: { params: membershipIdParams, body: changeMembershipRoleBody },
      handle: ({ params, body, context }) =>
        admin.access.changeMembershipRole(context.principal, {
          membershipId: params.membershipId,
          ...body,
        }),
    }),
  ] as readonly RouteDefinition[];
}
