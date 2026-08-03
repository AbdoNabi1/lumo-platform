import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, ValidationError } from "@platform/utils";
import { ExchangeRate } from "../domain/exchange-rate";
import { CogsSnapshot } from "../domain/cogs-snapshot";
import { CostComponent } from "../domain/value-objects/cost-component";
import { Money } from "@platform/domain";
import type { CogsSnapshotRepository, ExchangeRateRepository } from "../domain/repositories";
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

// ── Set Exchange Rate (immutable historical) ─────────────────────────────────

export interface SetExchangeRateInput extends CommandActor {
  readonly fromCurrency: string;
  readonly toCurrency: string;
  readonly rateScaled: number;
  readonly scale: number;
  readonly effectiveDate: Date;
}

export interface SetExchangeRateDeps extends BaseDeps {
  readonly rates: ExchangeRateRepository;
}

/**
 * Records a new **immutable historical** FX rate. Sensitive (step-up): a wrong rate distorts every
 * report that resolves it. Prior rates are never mutated — a correction is a new effective-dated rate.
 */
export class SetExchangeRate implements UseCase<SetExchangeRateInput, CreatedOutput, DomainError> {
  constructor(private readonly deps: SetExchangeRateDeps) {}

  async execute(input: SetExchangeRateInput): Promise<Result<CreatedOutput, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.set_exchange_rate", "finance:manage", { stepUp: true });
    if (!authorized.ok) return err(authorized.error);

    const id = UniqueEntityId.from(this.deps.idGenerator.generate());
    const rate = attempt(() =>
      ExchangeRate.create(id, {
        fromCurrency: input.fromCurrency,
        toCurrency: input.toCurrency,
        rateScaled: input.rateScaled,
        scale: input.scale,
        effectiveDate: input.effectiveDate,
      }),
    );
    if (!rate.ok) return err(rate.error);

    return this.deps.unitOfWork.run(async (tx) => {
      await this.deps.rates.add(rate.value, tx);
      const audited = await auditSigned(this.deps.security, "finance.set_exchange_rate", input.subject, {
        id: id.toString(),
        pair: `${input.fromCurrency}->${input.toCurrency}`,
        rateScaled: input.rateScaled,
      });
      if (!audited.ok) return err(audited.error);
      return ok({ id: id.toString() });
    });
  }
}

// ── Set Product Cost (immutable, effective-dated COGS snapshot) ──────────────

export interface CostComponentInput {
  readonly kind: string;
  readonly amountMinor: number;
  readonly currency: string;
}

export interface SetProductCostInput extends CommandActor {
  readonly productRef: string;
  readonly variantRef?: string;
  readonly components: readonly CostComponentInput[];
  readonly effectiveFrom: Date;
}

export interface SetProductCostDeps extends BaseDeps {
  readonly cogsSnapshots: CogsSnapshotRepository;
}

/**
 * Records a new **immutable, effective-dated** COGS snapshot for a product/variant. Historical cost
 * never changes; a new cost is a new snapshot with a later `effectiveFrom`. Orders keep the snapshot
 * effective at their date, so historical margins stay reproducible.
 */
export class SetProductCost implements UseCase<SetProductCostInput, CreatedOutput, DomainError> {
  constructor(private readonly deps: SetProductCostDeps) {}

  async execute(input: SetProductCostInput): Promise<Result<CreatedOutput, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.set_product_cost", "finance:manage");
    if (!authorized.ok) return err(authorized.error);
    if (input.components.length === 0) {
      return err(new ValidationError("A product cost needs at least one component", [{ field: "components", message: "at least one" }]));
    }

    const components: CostComponent[] = [];
    for (const component of input.components) {
      const amount = Money.create(component.amountMinor, component.currency);
      if (!amount.ok) return err(amount.error);
      const built = CostComponent.create(component.kind, amount.value);
      if (!built.ok) return err(built.error);
      components.push(built.value);
    }

    const id = UniqueEntityId.from(this.deps.idGenerator.generate());
    const snapshot = attempt(() =>
      CogsSnapshot.create(id, {
        productRef: input.productRef,
        variantRef: input.variantRef,
        components,
        effectiveFrom: input.effectiveFrom,
      }),
    );
    if (!snapshot.ok) return err(snapshot.error);

    return this.deps.unitOfWork.run(async (tx) => {
      await this.deps.cogsSnapshots.add(snapshot.value, tx);
      const audited = await auditSigned(this.deps.security, "finance.set_product_cost", input.subject, {
        id: id.toString(),
        productRef: input.productRef,
        unitCostMinor: snapshot.value.unitCost().amountMinor,
      });
      if (!audited.ok) return err(audited.error);
      return ok({ id: id.toString() });
    });
  }
}
