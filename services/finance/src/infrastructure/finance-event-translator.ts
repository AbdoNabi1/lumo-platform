import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { JournalPosted } from "../domain/events/journal-posted.event";
import { PeriodClosed } from "../domain/events/period-closed.event";
import { ExpenseCreated } from "../domain/events/expense-created.event";
import { BudgetUpdated } from "../domain/events/budget-updated.event";
import { SnapshotCreated } from "../domain/events/snapshot-created.event";
import { StatementGenerated } from "../domain/events/statement-generated.event";
import { CashflowUpdated } from "../domain/events/cashflow-updated.event";
import { TaxCalculated } from "../domain/events/tax-calculated.event";

/**
 * Maps Finance domain events to integration events for the outbox (keeps `@platform/domain` pure — no
 * `toIntegrationEvent()` on events). Every payload is the event's own PII-free `data` (ADR-0006),
 * tenant-scoped by the outbox envelope (ADR-0004). Published `type`s follow the platform contract
 * `<context>.<aggregate>.<event>` (enforced by `@platform/domain-events` `topicFor`; the Finance design
 * §8 uses this dotted form). Returns `undefined` for any event Finance does not publish.
 */
export class FinanceEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof JournalPosted) {
      return descriptor("finance.ledger.posted", "journal", event.data);
    }
    if (event instanceof PeriodClosed) {
      return descriptor("finance.period.closed", "fiscal_period", event.data);
    }
    if (event instanceof ExpenseCreated) {
      return descriptor("finance.expense.created", "expense", event.data);
    }
    if (event instanceof BudgetUpdated) {
      return descriptor("finance.budget.updated", "budget", event.data);
    }
    if (event instanceof SnapshotCreated) {
      return descriptor("finance.snapshot.created", "financial_snapshot", event.data);
    }
    if (event instanceof StatementGenerated) {
      return descriptor("finance.statement.generated", "financial_statement", event.data);
    }
    if (event instanceof CashflowUpdated) {
      return descriptor("finance.cashflow.updated", "cash_flow", event.data);
    }
    if (event instanceof TaxCalculated) {
      return descriptor("finance.tax.calculated", "tax", event.data);
    }
    return undefined;
  }
}

function descriptor(
  type: string,
  aggregateType: string,
  payload: unknown,
): IntegrationEventDescriptor {
  return { type, eventVersion: 1, aggregateType, payload };
}
