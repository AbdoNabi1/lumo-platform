import type { Result } from "@platform/types";
import type { Money } from "@platform/domain";

/**
 * Finance **integration ports** — interfaces only (design §7). Finance depends on abstractions; adapters
 * live in infrastructure (deferred). Every port is offline-fakeable (a hand-written stub satisfies it),
 * so all policies stay unit-testable with no external dependency. Persistence ports are the concrete
 * per-aggregate repositories in `../domain/repositories`; domain→integration event publishing reuses
 * `@platform/messaging` (`OutboxWriter` + `IntegrationEventTranslator`) — not re-declared here.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Read-model publish port — Analytics consumes Finance (one direction).
// ─────────────────────────────────────────────────────────────────────────────

export interface ReadModelPublisherPort {
  publish(modelName: string, key: string, payload: unknown): Promise<Result<void, Error>>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Marketing Spend port — READ the Analytics Marketing Spend Center (D-065/066). Consume-only.
// ─────────────────────────────────────────────────────────────────────────────

export interface MarketingSpendPort {
  spendForPeriod(periodKey: string, currency: string): Promise<Result<Money, Error>>;
}

// ─────────────────────────────────────────────────────────────────────────────
// AI port — reuse the AI Platform. PROPOSES-ONLY: returns proposals, never writes finance data.
// ─────────────────────────────────────────────────────────────────────────────

export type FinanceProposalKind =
  | "cash_forecast"
  | "profit_forecast"
  | "budget_suggestion"
  | "expense_categorization"
  | "tax_suggestion";

export interface FinanceProposal<T> {
  readonly kind: FinanceProposalKind;
  readonly proposal: T;
  readonly confidenceBasisPoints: number;
  /** Always false — a proposal is advisory; applying it is a separate, human-authorized command. */
  readonly applied: false;
}

export interface AiForecastPort {
  proposeCashForecast(periodKey: string, currency: string): Promise<Result<FinanceProposal<number>, Error>>;
  proposeProfitForecast(periodKey: string, currency: string): Promise<Result<FinanceProposal<number>, Error>>;
  proposeBudget(scope: string, periodKey: string): Promise<Result<FinanceProposal<number>, Error>>;
  proposeExpenseCategory(descriptionHash: string): Promise<Result<FinanceProposal<string>, Error>>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Security port — reuse the Security Platform (ADR-0023/D-073). No duplicated security.
// ─────────────────────────────────────────────────────────────────────────────

export type FinancePermission = "finance:read" | "finance:manage";

export interface SecurityPort {
  requirePermission(subject: string, action: FinancePermission): Promise<Result<void, Error>>;
  /** Step-up (re-auth) gate for sensitive financial actions. */
  requireStepUp(subject: string, action: string): Promise<Result<void, Error>>;
  /** WORM audit + digital signature of a financial mutation (Evidence Vault). */
  recordSignedAudit(entry: {
    readonly action: string;
    readonly subjectRef: string;
    readonly payloadHash: string;
  }): Promise<Result<void, Error>>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Accounting integration port — Integration Hub. Ports only; NO vendor logic in Finance.
// ─────────────────────────────────────────────────────────────────────────────

export type AccountingProvider =
  | "quickbooks"
  | "xero"
  | "zoho_books"
  | "oracle"
  | "sap"
  | "dynamics";

export interface AccountingIntegrationPort {
  readonly provider: AccountingProvider;
  /** Push an already-posted, immutable journal to the external ledger. */
  syncJournal(externalRef: string, payload: unknown): Promise<Result<void, Error>>;
}
