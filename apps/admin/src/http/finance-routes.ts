import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

// ── Request DTOs (zod = the validated boundary; never trust client input) ─────

const currency = z.string().length(3);
const nonNegMinor = z.number().int().nonnegative();

const createAccountBody = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(["asset", "liability", "equity", "revenue", "expense", "cogs", "contra_revenue"]),
  currency,
});
const createCostCenterBody = z.object({ code: z.string().min(1), name: z.string().min(1) });
const createExpenseCategoryBody = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  custom: z.boolean().optional(),
});
const defineTaxProfileBody = z.object({
  name: z.string().min(1),
  rates: z
    .array(
      z.object({
        kind: z.enum(["vat", "gst", "sales_tax", "country", "manual"]),
        basisPoints: z.number().int().nonnegative(),
        jurisdiction: z.string().optional(),
      }),
    )
    .min(1),
});
const openFiscalPeriodBody = z.object({
  periodKey: z.string().min(1),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
});
const setExchangeRateBody = z.object({
  fromCurrency: currency,
  toCurrency: currency,
  rateScaled: z.number().int().positive(),
  scale: z.number().int().nonnegative(),
  effectiveDate: z.coerce.date(),
});
const setProductCostBody = z.object({
  productRef: z.string().min(1),
  variantRef: z.string().min(1).optional(),
  components: z
    .array(
      z.object({
        kind: z.enum(["product", "variant", "supplier", "import", "shipping", "packaging", "manufacturing", "warehouse"]),
        amountMinor: nonNegMinor,
        currency,
      }),
    )
    .min(1),
  effectiveFrom: z.coerce.date(),
});
const recordExpenseBody = z.object({
  categoryRef: z.string().min(1),
  amountMinor: nonNegMinor,
  currency,
  incurredAt: z.coerce.date(),
  description: z.string().optional(),
  costCenterRef: z.string().min(1).optional(),
  recurring: z.boolean().optional(),
});
const createBudgetBody = z.object({
  scope: z.enum(["annual", "monthly", "department", "marketing", "ai"]),
  plannedMinor: nonNegMinor,
  currency,
  periodKey: z.string().min(1),
  departmentRef: z.string().min(1).optional(),
});
const reviseBudgetBody = z.object({ plannedMinor: nonNegMinor, currency });
const recordManualAdjustmentBody = z.object({
  reference: z.string().min(1),
  currency,
  occurredAt: z.coerce.date(),
  legs: z
    .array(
      z.object({
        accountRef: z.string().min(1),
        direction: z.enum(["debit", "credit"]),
        amountMinor: z.number().int().positive(),
        costCenterRef: z.string().min(1).optional(),
        memo: z.string().optional(),
      }),
    )
    .min(2),
  fiscalPeriodRef: z.string().min(1).optional(),
  memo: z.string().optional(),
});
const closeFiscalPeriodBody = z.object({ periodKey: z.string().min(1), currency });

const budgetIdParams = z.object({ budgetId: z.string().min(1) });

// Read query DTOs — currency filter, plus cursor pagination/sort/filter for the read-model list.
const currencyQuery = z.object({ currency });
const forecastQuery = z.object({ kind: z.enum(["cash", "profit"]), periodKey: z.string().min(1), currency });
const readModelParams = z.object({ model: z.string().min(1), key: z.string().min(1) });
const listReadModelQuery = z.object({
  model: z.string().min(1),
  // Validated pagination/sort/filter contract (applied by the materialised store adapter; see report).
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  sort: z.string().min(1).optional(),
  order: z.enum(["asc", "desc"]).optional(),
  dimension: z.string().min(1).optional(),
  periodKey: z.string().min(1).optional(),
});

/**
 * The v1 Finance admin HTTP surface (ADR-0024). Pure delegation to the Finance admin facade: zod
 * validates the boundary, the facade authorizes (AdminGuard: RBAC + immutable audit) and derives the
 * acting subject from the principal, and the Finance context owns all behaviour + presentation. Zero
 * business logic here. Mutations require `finance:manage`; reads require `finance:read`. The immutable
 * ledger, historical rates and historical COGS are append-only — there is no update/delete route.
 */
export function financeRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    // ---- reference data ----
    defineRoute({
      method: "POST", path: "/finance/accounts", version: 1, permission: "finance:manage", idempotent: true,
      summary: "Create a chart-of-accounts entry",
      schema: { body: createAccountBody },
      handle: ({ body, context }) => admin.finance.createAccount(context.principal, body),
    }),
    defineRoute({
      method: "POST", path: "/finance/cost-centers", version: 1, permission: "finance:manage", idempotent: true,
      summary: "Create a cost center",
      schema: { body: createCostCenterBody },
      handle: ({ body, context }) => admin.finance.createCostCenter(context.principal, body),
    }),
    defineRoute({
      method: "POST", path: "/finance/expense-categories", version: 1, permission: "finance:manage", idempotent: true,
      summary: "Create an expense category",
      schema: { body: createExpenseCategoryBody },
      handle: ({ body, context }) => admin.finance.createExpenseCategory(context.principal, body),
    }),
    defineRoute({
      method: "POST", path: "/finance/tax-profiles", version: 1, permission: "finance:manage", idempotent: true,
      summary: "Define a tax profile",
      schema: { body: defineTaxProfileBody },
      handle: ({ body, context }) => admin.finance.defineTaxProfile(context.principal, body),
    }),
    defineRoute({
      method: "POST", path: "/finance/fiscal-periods", version: 1, permission: "finance:manage", idempotent: true,
      summary: "Open a fiscal period",
      schema: { body: openFiscalPeriodBody },
      handle: ({ body, context }) => admin.finance.openFiscalPeriod(context.principal, body),
    }),

    // ---- historical (immutable, append-only) ----
    defineRoute({
      method: "POST", path: "/finance/exchange-rates", version: 1, permission: "finance:manage", idempotent: true,
      summary: "Record a historical exchange rate",
      schema: { body: setExchangeRateBody },
      handle: ({ body, context }) => admin.finance.setExchangeRate(context.principal, body),
    }),
    defineRoute({
      method: "POST", path: "/finance/product-costs", version: 1, permission: "finance:manage", idempotent: true,
      summary: "Record an effective-dated product cost (COGS) snapshot",
      schema: { body: setProductCostBody },
      handle: ({ body, context }) => admin.finance.setProductCost(context.principal, body),
    }),

    // ---- expense / budget ----
    defineRoute({
      method: "POST", path: "/finance/expenses", version: 1, permission: "finance:manage", idempotent: true,
      summary: "Record an operating expense",
      schema: { body: recordExpenseBody },
      handle: ({ body, context }) => admin.finance.recordExpense(context.principal, body),
    }),
    defineRoute({
      method: "POST", path: "/finance/budgets", version: 1, permission: "finance:manage", idempotent: true,
      summary: "Create a budget",
      schema: { body: createBudgetBody },
      handle: ({ body, context }) => admin.finance.createBudget(context.principal, body),
    }),
    defineRoute({
      method: "PATCH", path: "/finance/budgets/:budgetId", version: 1, permission: "finance:manage",
      summary: "Revise a budget's planned amount",
      schema: { params: budgetIdParams, body: reviseBudgetBody },
      handle: ({ params, body, context }) =>
        admin.finance.reviseBudget(context.principal, { budgetId: params.budgetId, ...body }),
    }),

    // ---- ledger ----
    defineRoute({
      method: "POST", path: "/finance/journals", version: 1, permission: "finance:manage", idempotent: true,
      summary: "Post a balanced manual adjustment to the ledger (step-up)",
      schema: { body: recordManualAdjustmentBody },
      handle: ({ body, context }) => admin.finance.recordManualAdjustment(context.principal, body),
    }),
    defineRoute({
      method: "POST", path: "/finance/fiscal-periods/close", version: 1, permission: "finance:manage", idempotent: true,
      summary: "Close a fiscal period and seal a financial snapshot (step-up)",
      schema: { body: closeFiscalPeriodBody },
      handle: ({ body, context }) => admin.finance.closeFiscalPeriod(context.principal, body),
    }),

    // ---- reads ----
    defineRoute({
      method: "GET", path: "/finance/statements/trial-balance", version: 1, permission: "finance:read",
      summary: "Trial balance over the immutable ledger",
      schema: { querystring: currencyQuery },
      handle: ({ query, context }) => admin.finance.trialBalance(context.principal, query),
    }),
    defineRoute({
      method: "GET", path: "/finance/statements/income", version: 1, permission: "finance:read",
      summary: "Income statement (P&L)",
      schema: { querystring: currencyQuery },
      handle: ({ query, context }) => admin.finance.incomeStatement(context.principal, query),
    }),
    defineRoute({
      method: "GET", path: "/finance/statements/balance-sheet", version: 1, permission: "finance:read",
      summary: "Balance sheet",
      schema: { querystring: currencyQuery },
      handle: ({ query, context }) => admin.finance.balanceSheet(context.principal, query),
    }),
    defineRoute({
      method: "GET", path: "/finance/forecasts", version: 1, permission: "finance:read",
      summary: "AI forecast (proposes-only; never writes finance data)",
      schema: { querystring: forecastQuery },
      handle: ({ query, context }) => admin.finance.generateForecast(context.principal, query),
    }),
    defineRoute({
      method: "GET", path: "/finance/read-models/:model/:key", version: 1, permission: "finance:read",
      summary: "Read a materialised financial read model by key",
      schema: { params: readModelParams },
      handle: ({ params, context }) => admin.finance.getReadModel(context.principal, params),
    }),
    defineRoute({
      method: "GET", path: "/finance/read-models", version: 1, permission: "finance:read",
      summary: "Query materialised financial read models (cursor pagination + sort + filter)",
      schema: { querystring: listReadModelQuery },
      handle: ({ query, context }) => {
        const filter: Record<string, string> = {};
        if (query.dimension !== undefined) filter["dimension"] = query.dimension;
        if (query.periodKey !== undefined) filter["periodKey"] = query.periodKey;
        return admin.finance.queryReadModel(context.principal, {
          model: query.model,
          filter: Object.keys(filter).length > 0 ? filter : undefined,
          sort: query.sort,
          order: query.order,
          limit: query.limit,
          cursor: query.cursor,
        });
      },
    }),
  ] as readonly RouteDefinition[];
}
