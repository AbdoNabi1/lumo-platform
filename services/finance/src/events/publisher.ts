/**
 * The `finance.*` integration-event contract Finance publishes (M4). Finance publishes these; it never
 * consumes its own. Types follow the platform's `<context>.<aggregate>.<event>` convention (enforced by
 * `@platform/domain-events` `topicFor`; the design §8 uses this dotted form). The domain→integration
 * mapping lives in the outbox translator (`infrastructure/finance-event-translator.ts`) — this module is
 * the single declaration of the published names so tests and docs assert one source of truth.
 */
export const FINANCE_PUBLISHED_EVENTS = [
  "finance.ledger.posted",
  "finance.period.closed",
  "finance.statement.generated",
  "finance.expense.created",
  "finance.budget.updated",
  "finance.cashflow.updated",
  "finance.tax.calculated",
  "finance.snapshot.created",
] as const;

export type FinancePublishedEvent = (typeof FINANCE_PUBLISHED_EVENTS)[number];
