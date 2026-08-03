import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import type { AccountMapping } from "../events/inbound-contracts";
import { FinanceConsumers } from "../events/consumers";
import type { JournalRepository } from "../domain/repositories";
import { attempt } from "./result-utils";

export interface PostOrderPaidJournalInput {
  readonly orderRef: string;
  readonly currency: string;
  readonly netMinor: number;
  readonly taxMinor: number;
  readonly occurredAt: Date;
}

export interface PostOrderPaidJournalOutput {
  readonly journalId: string;
  readonly totalDebitMinor: number;
}

export interface PostOrderPaidJournalDeps {
  readonly journals: JournalRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Chart-of-accounts references to post against (config, not logic — see `AccountMapping`). */
  readonly accounts: AccountMapping;
}

/**
 * Wraps `FinanceConsumers.onOrderPaid` (M4, pure) in an application use case: builds the balanced
 * sale-recognition journal and appends it to the immutable ledger inside the unit of work. This is
 * the missing half the M4 consumers were built for — the pure translation existed, but nothing
 * called it or persisted the result (Integration Sprint — Finance leg).
 *
 * No `authorize`/`auditSigned` gate (contrast `RecordManualAdjustment`): this posts automatically
 * off a real commerce event, not a human actor's command — there is no `subject` to authorize. The
 * event's own delivery guarantee (Postgres inbox, ADR-0003) is the integrity boundary here, same as
 * `MarkOrderPaid`/`CreateFulfillment`'s consumers.
 */
export class PostOrderPaidJournal
  implements UseCase<PostOrderPaidJournalInput, PostOrderPaidJournalOutput, DomainError>
{
  constructor(private readonly deps: PostOrderPaidJournalDeps) {}

  async execute(input: PostOrderPaidJournalInput): Promise<Result<PostOrderPaidJournalOutput, DomainError>> {
    const id = UniqueEntityId.from(this.deps.idGenerator.generate());
    const journal = attempt(() =>
      FinanceConsumers.onOrderPaid(
        {
          orderRef: input.orderRef,
          currency: input.currency,
          netMinor: input.netMinor,
          taxMinor: input.taxMinor,
          occurredAt: input.occurredAt,
        },
        this.deps.accounts,
        { journalId: id, eventId: this.deps.idGenerator.generate(), occurredAt: this.deps.clock.now() },
      ),
    );
    if (!journal.ok) return err(journal.error);

    return this.deps.unitOfWork.run(async (tx) => {
      await this.deps.journals.append(journal.value, tx);
      return ok({ journalId: id.toString(), totalDebitMinor: journal.value.totalDebitMinor });
    });
  }
}
