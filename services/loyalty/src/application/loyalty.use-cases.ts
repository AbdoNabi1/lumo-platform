import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import { LoyaltyAccount } from "../domain/loyalty-account";
import type { LoyaltyAccountRepository } from "../domain/loyalty-account-repository";
import { Reward } from "../domain/value-objects/reward";

export interface AccountOutput {
  readonly accountId: string;
  readonly status: string;
  readonly balance: number;
  readonly tier: string;
}

export interface LoyaltyDeps {
  readonly accounts: LoyaltyAccountRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

function present(account: LoyaltyAccount): AccountOutput {
  return { accountId: account.id.toString(), status: account.status.value, balance: account.balance, tier: account.tier.name };
}

export interface OpenAccountInput {
  readonly customerRef: string;
}

/** Opens a loyalty account for a customer (idempotent — one account per customer). */
export class OpenAccount implements UseCase<OpenAccountInput, AccountOutput, DomainError> {
  constructor(private readonly deps: LoyaltyDeps) {}
  async execute(input: OpenAccountInput): Promise<Result<AccountOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<AccountOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.accounts.findByCustomerRef(input.customerRef, tx);
      if (existing !== null) return ok(present(existing)); // idempotent open
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let account: LoyaltyAccount;
      try {
        account = LoyaltyAccount.open(id, input.customerRef, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.accounts.save(account, tx);
      return ok(present(account));
    });
  }
}

async function mutate(deps: LoyaltyDeps, accountId: string, apply: (a: LoyaltyAccount) => void): Promise<Result<AccountOutput, DomainError>> {
  return deps.unitOfWork.run<Result<AccountOutput, DomainError>>(async (tx) => {
    const account = await deps.accounts.findById(accountId, tx);
    if (account === null) return err(new NotFoundError("Loyalty account not found"));
    try {
      apply(account);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.accounts.save(account, tx);
    return ok(present(account));
  });
}

export interface AccountRef {
  readonly accountId: string;
}
export interface EarnPointsInput extends AccountRef {
  readonly points: number;
  readonly idempotencyKey: string;
  readonly kind?: "earn" | "cashback" | "referral";
  readonly ref?: string;
}

/** Earns points (kind earn/cashback/referral) — idempotent by key; may upgrade the tier. */
export class EarnPoints implements UseCase<EarnPointsInput, AccountOutput, DomainError> {
  constructor(private readonly deps: LoyaltyDeps) {}
  async execute(input: EarnPointsInput): Promise<Result<AccountOutput, DomainError>> {
    return mutate(this.deps, input.accountId, (a) => a.earn(input.points, input.kind ?? "earn", input.idempotencyKey, this.deps.idGenerator.generate(), this.deps.clock.now(), input.ref));
  }
}

export interface SpendPointsInput extends AccountRef {
  readonly points: number;
  readonly idempotencyKey: string;
  readonly ref?: string;
}

/** Spends points from the wallet — idempotent by key; requires sufficient balance. */
export class SpendPoints implements UseCase<SpendPointsInput, AccountOutput, DomainError> {
  constructor(private readonly deps: LoyaltyDeps) {}
  async execute(input: SpendPointsInput): Promise<Result<AccountOutput, DomainError>> {
    return mutate(this.deps, input.accountId, (a) => a.spend(input.points, input.idempotencyKey, this.deps.idGenerator.generate(), this.deps.clock.now(), input.ref));
  }
}

export interface RedeemRewardInput extends AccountRef {
  readonly rewardKey: string;
  readonly pointsCost: number;
  readonly idempotencyKey: string;
}

/** Redeems a reward by spending its points cost — emits `reward.redeemed` (never modifies an order). */
export class RedeemReward implements UseCase<RedeemRewardInput, AccountOutput, DomainError> {
  constructor(private readonly deps: LoyaltyDeps) {}
  async execute(input: RedeemRewardInput): Promise<Result<AccountOutput, DomainError>> {
    const reward = Reward.create(input.rewardKey, input.pointsCost);
    if (!reward.ok) return err(reward.error);
    return mutate(this.deps, input.accountId, (a) => a.redeemReward(reward.value, input.idempotencyKey, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface AdvanceAccountInput extends AccountRef {
  readonly to: string;
}

/** Advances a loyalty account lifecycle (suspend / resume / close). */
export class AdvanceAccount implements UseCase<AdvanceAccountInput, AccountOutput, DomainError> {
  constructor(private readonly deps: LoyaltyDeps) {}
  async execute(input: AdvanceAccountInput): Promise<Result<AccountOutput, DomainError>> {
    return mutate(this.deps, input.accountId, (a) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "suspended") a.suspend(eventId, now);
      else if (input.to === "active") a.resume(eventId, now);
      else if (input.to === "closed") a.close(eventId, now);
      else throw new BusinessRuleError(`"${input.to}" is not a permitted loyalty account advance target`);
    });
  }
}
