# ADR-0024: Finance context — the financial source of truth (immutable ledger, consumes events)

- **Status:** Proposed
- **Date:** 2026-07-10
- **Deciders:** Staff architecture (Sprint 3.1 — Finance Platform, design only)
- **Affected documents:** 03, 22; arch 10A + analytics/01 (analytics/semantic layer), D-064/065/066
  (semantic layer + editable reports + Marketing Spend), ADR-0009 (WORM), ADR-0013 (append-only ledger
  pattern), ADR-0023/doc 27 (security), Sprint 2.5 (AI). Design detail in
  `docs/implementation/SPRINT_3_1_FINANCE_PLATFORM_DESIGN.md`.

## Context

The platform needs a **financial source of truth** — an immutable ledger, COGS, gross/net profit,
expenses, budgets, multi-currency, cash flow, and financial statements (P&L/balance-sheet/cash-flow).
This capability has **no existing owner**: Orders/Payments own transactions (not accounting), Inventory
owns stock (not COGS accounting), and Analytics owns *reporting/metrics* (not the authoritative
financial ledger). The Marketing Spend Center (D-065/066) was explicitly flagged as "could move to a
future Finance context." Finance is a distinct bounded domain (accounting language, immutable ledger,
different change cadence and audience — finance/CFO).

Hard constraints: Finance **owns financial data only** and **never owns Orders/Payments/Customers/
Inventory/Analytics** — it **consumes their events**; **Analytics consumes Finance read models** (one
direction); **no duplicated Analytics calculations** (reuse the semantic layer); additive only.

## Decision

**We will add a new bounded context: `Finance` (`@platform/finance`, schema `finance`) — the financial
source of truth.**

1. **Owns (financial data only):** `LedgerEntry` (**immutable append-only** double-entry ledger —
   revenue/refunds/discounts/taxes/shipping/fees/commission/manual-adjustments), `Account` (chart of
   accounts), `ProductCost` (**historical/effective-dated — never changes**), `Expense` +
   `ExpenseCategory` (merchant-created), `Budget`, `ExchangeRate` (**immutable historical**), `TaxRule`,
   `FinancialStatementDefinition`, and the financial **read models** (gross/net profit, cash flow,
   profitability, budget variance).
2. **Consumes events, owns no source (arch 03 §2.2/§2.5):** posts to its ledger from `orders.*`,
   `payments.*`, `inventory.*`, `pricing.*` events (bare-id source refs); it **never mutates** Orders/
   Payments/Customers/Inventory/Analytics. Manual financial data (salaries/fixed-expenses/adjustments/
   balance-sheet items not derivable from commerce events) is entered as `Expense`/`Account`/
   `LedgerEntry`.
3. **Reuses, never duplicates:**
   - **Semantic layer + metrics (D-064):** financial metrics (gross/net profit, EBIT/EBITDA, margins,
     ROAS/MER/CAC/LTV:CAC) are **canonical MetricDefinitions in the Analytics semantic layer** resolving
     **over Finance read models** — **no duplicated calculations** (constraint). Finance provides the
     data; the semantic layer defines the metric once.
   - **Editable reports + dashboards (D-065):** P&L/balance-sheet/cash-flow/profitability are **editable
     templates** rendered by the Analytics report/dashboard builder over Finance read models.
   - **Marketing Spend Center (D-065/066):** consumed (not re-entered) for marketing finance / net
     profit — no duplication. (Fully migrating spend ownership into Finance is a future ADR, as it would
     touch Analytics.)
   - **AI Platform (Sprint 2.5):** forecasting (revenue/expenses/profit/cash-flow/inventory-cost) is
     **proposes-only** — never changes data.
   - **Security (ADR-0023/doc 27):** financial permissions (step-up, Keto), approval workflows (Workflow),
     WORM audit + Digital Evidence Vault (D-073), digital signatures (CryptoProvider, D-073).
   - **Integration Hub:** accounting connectors (QuickBooks/Xero/Zoho/SAP/Oracle/Dynamics) — **ports
     only**, deferred.
4. **Immutability:** the ledger is append-only (ADR-0013 pattern); historical costs + exchange rates
   never change (effective-dated); corrections are new reversing entries — **historical reports never
   change** (multi-currency uses the historical rate).
5. **Direction of dependency:** Finance **publishes read models; Analytics consumes them** (not the
   reverse) — Finance is upstream of financial reporting.

## Consequences

- **Positive:** one authoritative, immutable financial ledger; clean event-driven ingestion (owns no
  source); metrics stay single-defined in the semantic layer (no duplication); financial statements
  reuse the editable-report/dashboard platform; security/audit/signatures reuse the Security platform.
  Finance becomes the CFO-grade source of truth without duplicating commerce contexts.
- **Negative / trade-offs:** a new context is real surface. Some financial data (salaries/fixed costs/
  balance-sheet items) isn't derivable from commerce events and must be entered manually. Marketing
  spend temporarily stays in Analytics (consumed by Finance) until a future consolidation ADR. Ledger
  correctness (double-entry, reconciliation) is a real obligation. Read models depend on ClickHouse/CDC
  (G-8, deferred).
- **Follow-ups:** doc 22 gains a `Finance` row; `finance.*` events land in doc 20 with translators;
  the Analytics semantic layer gains financial MetricDefinitions over Finance read models (additive,
  in Analytics — coordinated, not a Finance write); accounting connectors + AI FP&A + multi-entity
  consolidation are future milestones/ADRs; migrating Marketing-Spend ownership into Finance is a
  future ADR.

## Alternatives considered

- **Put financial data in Analytics** — rejected: Analytics is read-model/reporting (consumes Finance);
  the authoritative immutable ledger is a different domain with different immutability/audit needs.
- **Put COGS/ledger in Orders/Payments/Inventory** — rejected: those own transactions/stock, not
  accounting; Finance consumes their events and keeps the financial record separate (like Orders'
  snapshot pattern insulates history).
- **Finance owns Marketing Spend now (move it from Analytics)** — deferred: moving it modifies Analytics
  (forbidden this sprint); Finance consumes it; a future ADR consolidates.
- **Duplicate profit/margin/ROAS calculations in Finance** — rejected: violates semantic-layer
  compliance; metrics are defined once in the semantic layer over Finance read models.
