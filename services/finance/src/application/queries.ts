import type { UseCase } from "@platform/application";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { AccountTypeValue } from "../domain/value-objects/account-type";
import type { LedgerEntry } from "../domain/value-objects/ledger-entry";
import {
  StatementBuilder,
  type BalanceSheet,
  type IncomeStatement,
} from "../services/statement-builder";
import type { TrialBalance } from "../services/ledger-service";
import type { AccountRepository, JournalRepository } from "../domain/repositories";
import type { SecurityPort } from "../ports";
import { authorize } from "./security";
import type { CommandActor } from "./reference-data.commands";

export interface StatementQueryInput extends CommandActor {
  readonly currency: string;
}

export interface QueryDeps {
  readonly journals: JournalRepository;
  readonly accounts: AccountRepository;
  readonly security: SecurityPort;
}

/**
 * Builds the account-type lookup the statement builders need from the account repository — loading only
 * the accounts actually referenced by the ledger entries (no full-table scan, no N+1 beyond the
 * distinct set). Returns a `NotFoundError` if the ledger references an unknown account.
 */
async function loadEntriesAndTypes(
  deps: QueryDeps,
): Promise<Result<{ entries: readonly LedgerEntry[]; typeOf: (ref: string) => AccountTypeValue }, DomainError>> {
  const entries = await deps.journals.listEntries();
  const typeByAccount = new Map<string, AccountTypeValue>();
  for (const ref of new Set(entries.map((e) => e.accountRef))) {
    const account = await deps.accounts.findById(ref);
    if (account === null) {
      return err(new NotFoundError("Account referenced by ledger not found", { context: { accountRef: ref } }));
    }
    typeByAccount.set(ref, account.type.value);
  }
  const typeOf = (ref: string): AccountTypeValue => {
    const type = typeByAccount.get(ref);
    if (type === undefined) throw new NotFoundError("Missing account type", { context: { accountRef: ref } });
    return type;
  };
  return ok({ entries, typeOf });
}

/** Read-only trial balance over the immutable ledger (`finance:read`). */
export class TrialBalanceQuery implements UseCase<StatementQueryInput, TrialBalance, DomainError> {
  constructor(private readonly deps: QueryDeps) {}

  async execute(input: StatementQueryInput): Promise<Result<TrialBalance, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.trial_balance", "finance:read");
    if (!authorized.ok) return err(authorized.error);
    const loaded = await loadEntriesAndTypes(this.deps);
    if (!loaded.ok) return err(loaded.error);
    return ok(StatementBuilder.trialBalance(loaded.value.entries, input.currency, loaded.value.typeOf));
  }
}

/** Read-only income statement (P&L) over the immutable ledger (`finance:read`). */
export class IncomeStatementQuery
  implements UseCase<StatementQueryInput, IncomeStatement, DomainError>
{
  constructor(private readonly deps: QueryDeps) {}

  async execute(input: StatementQueryInput): Promise<Result<IncomeStatement, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.income_statement", "finance:read");
    if (!authorized.ok) return err(authorized.error);
    const loaded = await loadEntriesAndTypes(this.deps);
    if (!loaded.ok) return err(loaded.error);
    return ok(StatementBuilder.incomeStatement(loaded.value.entries, input.currency, loaded.value.typeOf));
  }
}

/** Read-only balance sheet over the immutable ledger (`finance:read`). */
export class BalanceSheetQuery implements UseCase<StatementQueryInput, BalanceSheet, DomainError> {
  constructor(private readonly deps: QueryDeps) {}

  async execute(input: StatementQueryInput): Promise<Result<BalanceSheet, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.balance_sheet", "finance:read");
    if (!authorized.ok) return err(authorized.error);
    const loaded = await loadEntriesAndTypes(this.deps);
    if (!loaded.ok) return err(loaded.error);
    return ok(StatementBuilder.balanceSheet(loaded.value.entries, input.currency, loaded.value.typeOf));
  }
}
