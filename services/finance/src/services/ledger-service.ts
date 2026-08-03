import { BusinessRuleError } from "@platform/domain";
import type { LedgerEntry } from "../domain/value-objects/ledger-entry";
import type { LedgerDirection } from "../domain/value-objects/ledger-direction";
import { Balance } from "../domain/value-objects/balance";

export interface AccountBalance {
  readonly accountRef: string;
  readonly debitMinor: number;
  readonly creditMinor: number;
  /** Signed balance on the account's normal side (debit-normal: debit − credit; credit-normal: reverse). */
  readonly balance: Balance;
}

export interface TrialBalance {
  readonly currency: string;
  readonly accounts: readonly AccountBalance[];
  readonly totalDebitMinor: number;
  readonly totalCreditMinor: number;
  /** The fundamental ledger invariant: across all accounts, debits equal credits. */
  readonly isBalanced: boolean;
}

/** Resolves an account's normal (increasing) side — typically `account.type.normalSide`. */
export type NormalSideLookup = (accountRef: string) => LedgerDirection;

/**
 * Derives balances from the **immutable, append-only** ledger. The ledger stores positive `Money`
 * magnitudes with a debit/credit direction; a signed balance is *computed* here (never stored) as a
 * {@link Balance}, its sign taken from the account's normal side. The trial balance re-proves the
 * double-entry invariant (Σ debits = Σ credits) over any set of entries. Pure and offline.
 */
export const LedgerService = {
  trialBalance(
    entries: readonly LedgerEntry[],
    currency: string,
    normalSideOf: NormalSideLookup,
  ): TrialBalance {
    const debitByAccount = new Map<string, number>();
    const creditByAccount = new Map<string, number>();

    for (const entry of entries) {
      if (entry.amount.currency !== currency) {
        throw new BusinessRuleError(
          `Ledger entry currency ${entry.amount.currency} != trial-balance currency ${currency}`,
        );
      }
      const bucket = entry.direction === "debit" ? debitByAccount : creditByAccount;
      bucket.set(entry.accountRef, (bucket.get(entry.accountRef) ?? 0) + entry.amount.amountMinor);
    }

    const accountRefs = new Set<string>([...debitByAccount.keys(), ...creditByAccount.keys()]);
    const accounts: AccountBalance[] = [];
    let totalDebitMinor = 0;
    let totalCreditMinor = 0;

    for (const accountRef of [...accountRefs].sort()) {
      const debitMinor = debitByAccount.get(accountRef) ?? 0;
      const creditMinor = creditByAccount.get(accountRef) ?? 0;
      totalDebitMinor += debitMinor;
      totalCreditMinor += creditMinor;
      const signed =
        normalSideOf(accountRef) === "debit" ? debitMinor - creditMinor : creditMinor - debitMinor;
      const balance = Balance.create(signed, currency);
      if (!balance.ok) throw balance.error;
      accounts.push({ accountRef, debitMinor, creditMinor, balance: balance.value });
    }

    return {
      currency,
      accounts,
      totalDebitMinor,
      totalCreditMinor,
      isBalanced: totalDebitMinor === totalCreditMinor,
    };
  },

  /** The signed balance of a single account over the given entries. */
  accountBalance(
    accountRef: string,
    entries: readonly LedgerEntry[],
    currency: string,
    normalSideOf: NormalSideLookup,
  ): Balance {
    const scoped = entries.filter((e) => e.accountRef === accountRef);
    const trial = LedgerService.trialBalance(scoped, currency, normalSideOf);
    return trial.accounts[0]?.balance ?? Balance.zero(currency);
  },
};
