import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, ValidationError } from "@platform/utils";
import { Account } from "../domain/account";
import { CostCenter } from "../domain/cost-center";
import { ExpenseCategory } from "../domain/expense-category";
import { TaxProfile } from "../domain/tax-profile";
import { ShippingRateCard } from "../domain/shipping-rate-card";
import { FiscalPeriod } from "../domain/fiscal-period";
import { AccountType } from "../domain/value-objects/account-type";
import { Currency } from "../domain/value-objects/currency";
import { TaxRate } from "../domain/value-objects/tax-rate";
import { ShippingRate } from "../domain/value-objects/shipping-rate";
import type {
  AccountRepository,
  CostCenterRepository,
  ExpenseCategoryRepository,
  FiscalPeriodRepository,
  TaxProfileRepository,
  ShippingRateCardRepository,
} from "../domain/repositories";
import type { SecurityPort } from "../ports";
import { authorize, auditSigned } from "./security";

export interface CommandActor {
  /** The authenticated principal id performing the action (for permission + audit). */
  readonly subject: string;
}

export interface CreatedOutput {
  readonly id: string;
}

interface BaseDeps {
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly security: SecurityPort;
}

// ── Create Account ───────────────────────────────────────────────────────────

export interface CreateAccountInput extends CommandActor {
  readonly code: string;
  readonly name: string;
  readonly type: string;
  readonly currency: string;
}

export interface CreateAccountDeps extends BaseDeps {
  readonly accounts: AccountRepository;
}

/** Adds a chart-of-accounts entry (reference data for the ledger). */
export class CreateAccount implements UseCase<CreateAccountInput, CreatedOutput, DomainError> {
  constructor(private readonly deps: CreateAccountDeps) {}

  async execute(input: CreateAccountInput): Promise<Result<CreatedOutput, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.create_account", "finance:manage");
    if (!authorized.ok) return err(authorized.error);

    const type = AccountType.create(input.type);
    if (!type.ok) return err(type.error);
    const currency = Currency.create(input.currency);
    if (!currency.ok) return err(currency.error);
    if (input.code.trim().length === 0 || input.name.trim().length === 0) {
      return err(new ValidationError("Account code and name are required", [{ field: "code", message: "required" }]));
    }

    return this.deps.unitOfWork.run(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const account = Account.create(id, {
        code: input.code.trim(),
        name: input.name.trim(),
        type: type.value,
        currency: currency.value,
      });
      await this.deps.accounts.save(account, tx);
      const audited = await auditSigned(this.deps.security, "finance.create_account", input.subject, {
        id: id.toString(),
        code: input.code,
        type: input.type,
      });
      if (!audited.ok) return err(audited.error);
      return ok({ id: id.toString() });
    });
  }
}

// ── Create Cost Center ───────────────────────────────────────────────────────

export interface CreateCostCenterInput extends CommandActor {
  readonly code: string;
  readonly name: string;
}

export interface CreateCostCenterDeps extends BaseDeps {
  readonly costCenters: CostCenterRepository;
}

/** Adds a cost center (a dimension for attributing expenses/postings). */
export class CreateCostCenter
  implements UseCase<CreateCostCenterInput, CreatedOutput, DomainError>
{
  constructor(private readonly deps: CreateCostCenterDeps) {}

  async execute(input: CreateCostCenterInput): Promise<Result<CreatedOutput, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.create_cost_center", "finance:manage");
    if (!authorized.ok) return err(authorized.error);
    if (input.code.trim().length === 0 || input.name.trim().length === 0) {
      return err(new ValidationError("Cost center code and name are required", [{ field: "code", message: "required" }]));
    }

    return this.deps.unitOfWork.run(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      await this.deps.costCenters.save(CostCenter.create(id, input.code.trim(), input.name.trim()), tx);
      const audited = await auditSigned(this.deps.security, "finance.create_cost_center", input.subject, {
        id: id.toString(),
        code: input.code,
      });
      if (!audited.ok) return err(audited.error);
      return ok({ id: id.toString() });
    });
  }
}

// ── Create Expense Category ──────────────────────────────────────────────────

export interface CreateExpenseCategoryInput extends CommandActor {
  readonly code: string;
  readonly name: string;
  readonly custom?: boolean;
}

export interface CreateExpenseCategoryDeps extends BaseDeps {
  readonly categories: ExpenseCategoryRepository;
}

/** Adds an expense category (built-in or merchant-created custom). */
export class CreateExpenseCategory
  implements UseCase<CreateExpenseCategoryInput, CreatedOutput, DomainError>
{
  constructor(private readonly deps: CreateExpenseCategoryDeps) {}

  async execute(input: CreateExpenseCategoryInput): Promise<Result<CreatedOutput, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.create_expense_category", "finance:manage");
    if (!authorized.ok) return err(authorized.error);
    if (input.code.trim().length === 0 || input.name.trim().length === 0) {
      return err(new ValidationError("Category code and name are required", [{ field: "code", message: "required" }]));
    }

    return this.deps.unitOfWork.run(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      await this.deps.categories.save(
        ExpenseCategory.create(id, input.code.trim(), input.name.trim(), input.custom ?? false),
        tx,
      );
      const audited = await auditSigned(this.deps.security, "finance.create_expense_category", input.subject, {
        id: id.toString(),
        code: input.code,
      });
      if (!audited.ok) return err(audited.error);
      return ok({ id: id.toString() });
    });
  }
}

// ── Define Tax Profile ───────────────────────────────────────────────────────

export interface TaxRateInput {
  readonly kind: string;
  readonly basisPoints: number;
  readonly jurisdiction?: string;
}

export interface DefineTaxProfileInput extends CommandActor {
  readonly name: string;
  readonly rates: readonly TaxRateInput[];
}

export interface DefineTaxProfileDeps extends BaseDeps {
  readonly taxProfiles: TaxProfileRepository;
}

/** Defines a named set of tax rates (e.g. a country/market VAT profile). */
export class DefineTaxProfile
  implements UseCase<DefineTaxProfileInput, CreatedOutput, DomainError>
{
  constructor(private readonly deps: DefineTaxProfileDeps) {}

  async execute(input: DefineTaxProfileInput): Promise<Result<CreatedOutput, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.define_tax_profile", "finance:manage");
    if (!authorized.ok) return err(authorized.error);
    if (input.rates.length === 0) {
      return err(new ValidationError("A tax profile needs at least one rate", [{ field: "rates", message: "at least one" }]));
    }

    const rates: TaxRate[] = [];
    for (const rate of input.rates) {
      const built = TaxRate.create(rate.kind, rate.basisPoints, rate.jurisdiction);
      if (!built.ok) return err(built.error);
      rates.push(built.value);
    }

    return this.deps.unitOfWork.run(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      await this.deps.taxProfiles.save(TaxProfile.create(id, input.name, rates), tx);
      const audited = await auditSigned(this.deps.security, "finance.define_tax_profile", input.subject, {
        id: id.toString(),
        name: input.name,
        rateCount: rates.length,
      });
      if (!audited.ok) return err(audited.error);
      return ok({ id: id.toString() });
    });
  }
}

// ── Define Shipping Rate Card ────────────────────────────────────────────────

export interface ShippingRateInput {
  readonly method: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly jurisdiction?: string;
}

export interface DefineShippingRateCardInput extends CommandActor {
  readonly name: string;
  readonly rates: readonly ShippingRateInput[];
}

export interface DefineShippingRateCardDeps extends BaseDeps {
  readonly shippingRateCards: ShippingRateCardRepository;
}

/**
 * Defines a named set of shipping rates (e.g. a country/market rate card). Mirrors
 * {@link DefineTaxProfile} — Finance owns the money, Shipping only ever consumes a calculated
 * charge (Integration Sprint, Phase 1 wave 2).
 */
export class DefineShippingRateCard
  implements UseCase<DefineShippingRateCardInput, CreatedOutput, DomainError>
{
  constructor(private readonly deps: DefineShippingRateCardDeps) {}

  async execute(input: DefineShippingRateCardInput): Promise<Result<CreatedOutput, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.define_shipping_rate_card", "finance:manage");
    if (!authorized.ok) return err(authorized.error);
    if (input.rates.length === 0) {
      return err(new ValidationError("A shipping rate card needs at least one rate", [{ field: "rates", message: "at least one" }]));
    }

    const rates: ShippingRate[] = [];
    for (const rate of input.rates) {
      const built = ShippingRate.create(rate.method, rate.amountMinor, rate.currency, rate.jurisdiction);
      if (!built.ok) return err(built.error);
      rates.push(built.value);
    }

    return this.deps.unitOfWork.run(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      await this.deps.shippingRateCards.save(ShippingRateCard.create(id, input.name, rates), tx);
      const audited = await auditSigned(this.deps.security, "finance.define_shipping_rate_card", input.subject, {
        id: id.toString(),
        name: input.name,
        rateCount: rates.length,
      });
      if (!audited.ok) return err(audited.error);
      return ok({ id: id.toString() });
    });
  }
}

// ── Open Fiscal Period ───────────────────────────────────────────────────────

export interface OpenFiscalPeriodInput extends CommandActor {
  readonly periodKey: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
}

export interface OpenFiscalPeriodDeps extends BaseDeps {
  readonly periods: FiscalPeriodRepository;
}

/** Opens an accounting period (postings are only allowed into an open period). */
export class OpenFiscalPeriod
  implements UseCase<OpenFiscalPeriodInput, CreatedOutput, DomainError>
{
  constructor(private readonly deps: OpenFiscalPeriodDeps) {}

  async execute(input: OpenFiscalPeriodInput): Promise<Result<CreatedOutput, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.open_period", "finance:manage");
    if (!authorized.ok) return err(authorized.error);
    if (input.endsAt.getTime() <= input.startsAt.getTime()) {
      return err(new ValidationError("Fiscal period must end after it starts", [{ field: "endsAt", message: "after startsAt" }]));
    }
    const existing = await this.deps.periods.findByPeriodKey(input.periodKey);
    if (existing !== null) {
      return err(new ValidationError("Fiscal period already exists", [{ field: "periodKey", message: "duplicate" }]));
    }

    return this.deps.unitOfWork.run(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      await this.deps.periods.save(FiscalPeriod.open(id, input.periodKey, input.startsAt, input.endsAt), tx);
      const audited = await auditSigned(this.deps.security, "finance.open_period", input.subject, {
        id: id.toString(),
        periodKey: input.periodKey,
      });
      if (!audited.ok) return err(audited.error);
      return ok({ id: id.toString() });
    });
  }
}
