import { DomainEvent, type DomainEventProps } from "@platform/domain";

export type FinancialStatementType = "pnl" | "balance_sheet" | "cash_flow" | "trial_balance";

export interface StatementGeneratedData {
  readonly statementType: FinancialStatementType;
  readonly periodKey: string;
  readonly currency: string;
  /** Headline figure of the statement in minor units (net income / net cash flow / total). */
  readonly headlineMinor: number;
  readonly balanced: boolean;
}

/**
 * Raised when a financial statement is built from the immutable ledger (`finance.statement_generated`).
 * PII-free: carries only the statement type, period, currency and a headline figure (ADR-0006).
 */
export class StatementGenerated extends DomainEvent {
  readonly eventName = "finance.statement_generated";
  readonly data: StatementGeneratedData;

  constructor(props: DomainEventProps, data: StatementGeneratedData) {
    super(props);
    this.data = data;
  }
}
