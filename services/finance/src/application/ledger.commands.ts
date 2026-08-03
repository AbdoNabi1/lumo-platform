import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { Money, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError, ValidationError } from "@platform/utils";
import type { AccountTypeValue } from "../domain/value-objects/account-type";
import type { LedgerDirection } from "../domain/value-objects/ledger-direction";
import { LedgerPoster, type PostingLeg } from "../services/ledger-poster";
import { FiscalClosingService } from "../services/fiscal-closing";
import type {
  AccountRepository,
  FinancialSnapshotRepository,
  FiscalPeriodRepository,
  JournalRepository,
} from "../domain/repositories";
import type { SecurityPort } from "../ports";
import { authorize, auditSigned } from "./security";
import { attempt } from "./result-utils";
import type { CommandActor, CreatedOutput } from "./reference-data.commands";

interface BaseDeps {
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly security: SecurityPort;
}

// ── Record Manual Adjustment (post a balanced journal to the ledger) ─────────

export interface ManualLegInput {
  readonly accountRef: string;
  readonly direction: LedgerDirection;
  readonly amountMinor: number;
  readonly costCenterRef?: string;
  readonly memo?: string;
}

export interface RecordManualAdjustmentInput extends CommandActor {
  readonly reference: string;
  readonly currency: string;
  readonly occurredAt: Date;
  readonly legs: readonly ManualLegInput[];
  readonly fiscalPeriodRef?: string;
  readonly memo?: string;
}

export interface RecordManualAdjustmentDeps extends BaseDeps {
  readonly journals: JournalRepository;
  readonly periods: FiscalPeriodRepository;
}

/**
 * Posts a balanced manual adjustment to the **immutable** ledger. Sensitive (step-up): manual entries
 * bypass the automated commerce postings. Refuses to post into a closed period. The journal's balance
 * invariant (≥2 lines, one currency, debits = credits) is enforced by the domain.
 */
export class RecordManualAdjustment
  implements UseCase<RecordManualAdjustmentInput, CreatedOutput, DomainError>
{
  constructor(private readonly deps: RecordManualAdjustmentDeps) {}

  async execute(input: RecordManualAdjustmentInput): Promise<Result<CreatedOutput, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.manual_adjustment", "finance:manage", { stepUp: true });
    if (!authorized.ok) return err(authorized.error);

    if (input.fiscalPeriodRef !== undefined) {
      const period = await this.deps.periods.findById(input.fiscalPeriodRef);
      if (period === null) {
        return err(new NotFoundError("Fiscal period not found", { context: { ref: input.fiscalPeriodRef } }));
      }
      if (!period.isOpen) {
        return err(new ValidationError("Cannot post into a closed period", [{ field: "fiscalPeriodRef", message: "closed" }]));
      }
    }

    const legs: PostingLeg[] = [];
    for (const leg of input.legs) {
      const amount = Money.create(leg.amountMinor, input.currency);
      if (!amount.ok) return err(amount.error);
      legs.push({ accountRef: leg.accountRef, direction: leg.direction, amount: amount.value, costCenterRef: leg.costCenterRef, memo: leg.memo });
    }

    const id = UniqueEntityId.from(this.deps.idGenerator.generate());
    const journal = attempt(() =>
      LedgerPoster.post(
        id,
        { reference: input.reference, currency: input.currency, occurredAt: input.occurredAt, legs, fiscalPeriodRef: input.fiscalPeriodRef, memo: input.memo },
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      ),
    );
    if (!journal.ok) return err(journal.error);

    return this.deps.unitOfWork.run(async (tx) => {
      await this.deps.journals.append(journal.value, tx);
      const audited = await auditSigned(this.deps.security, "finance.manual_adjustment", input.subject, {
        id: id.toString(),
        reference: input.reference,
        totalMinor: journal.value.totalDebitMinor,
      });
      if (!audited.ok) return err(audited.error);
      return ok({ id: id.toString() });
    });
  }
}

// ── Close Fiscal Period (seal a snapshot from the ledger + close) ────────────

export interface CloseFiscalPeriodInput extends CommandActor {
  readonly periodKey: string;
  readonly currency: string;
}

export interface CloseFiscalPeriodOutput {
  readonly periodKey: string;
  readonly snapshotId: string;
  readonly netProfitMinor: number;
}

export interface CloseFiscalPeriodDeps extends BaseDeps {
  readonly periods: FiscalPeriodRepository;
  readonly journals: JournalRepository;
  readonly accounts: AccountRepository;
  readonly financialSnapshots: FinancialSnapshotRepository;
}

/**
 * Fiscal close: builds the period's headline figures from the immutable ledger, seals an immutable
 * {@link FinancialSnapshot}, and closes the period (freezing it against further postings). Sensitive
 * (step-up). Idempotency: a closed period cannot be closed again (enforced by the domain).
 */
export class CloseFiscalPeriod
  implements UseCase<CloseFiscalPeriodInput, CloseFiscalPeriodOutput, DomainError>
{
  constructor(private readonly deps: CloseFiscalPeriodDeps) {}

  async execute(input: CloseFiscalPeriodInput): Promise<Result<CloseFiscalPeriodOutput, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.close_period", "finance:manage", { stepUp: true });
    if (!authorized.ok) return err(authorized.error);

    const period = await this.deps.periods.findByPeriodKey(input.periodKey);
    if (period === null) {
      return err(new NotFoundError("Fiscal period not found", { context: { periodKey: input.periodKey } }));
    }

    const entries = await this.deps.journals.listEntries();
    const typeByAccount = new Map<string, AccountTypeValue>();
    for (const ref of new Set(entries.map((e) => e.accountRef))) {
      const account = await this.deps.accounts.findById(ref);
      if (account === null) {
        return err(new NotFoundError("Account referenced by ledger not found", { context: { accountRef: ref } }));
      }
      typeByAccount.set(ref, account.type.value);
    }

    const snapshotId = UniqueEntityId.from(this.deps.idGenerator.generate());
    const closed = attempt(() =>
      FiscalClosingService.close(
        period,
        entries,
        input.currency,
        (ref) => {
          const type = typeByAccount.get(ref);
          if (type === undefined) throw new NotFoundError("Missing account type", { context: { accountRef: ref } });
          return type;
        },
        snapshotId,
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      ),
    );
    if (!closed.ok) return err(closed.error);

    return this.deps.unitOfWork.run(async (tx) => {
      await this.deps.financialSnapshots.add(closed.value.snapshot, tx);
      await this.deps.periods.save(closed.value.period, tx);
      const audited = await auditSigned(this.deps.security, "finance.close_period", input.subject, {
        periodKey: input.periodKey,
        snapshotId: snapshotId.toString(),
        netProfitMinor: closed.value.snapshot.netProfit.amountMinor,
      });
      if (!audited.ok) return err(audited.error);
      return ok({
        periodKey: input.periodKey,
        snapshotId: snapshotId.toString(),
        netProfitMinor: closed.value.snapshot.netProfit.amountMinor,
      });
    });
  }
}
