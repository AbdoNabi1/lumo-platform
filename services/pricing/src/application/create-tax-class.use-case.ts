import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { ConflictError, type DomainError } from "@platform/utils";
import { TaxClass } from "../domain/tax-class";
import type { TaxClassRepository } from "../domain/tax-class-repository";

export interface CreateTaxClassInput {
  readonly code: string;
  readonly name: string;
}

export interface CreateTaxClassOutput {
  readonly id: string;
}

export interface CreateTaxClassDeps {
  readonly taxClasses: TaxClassRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Creates a tax-class classification. `code` is the natural key and must be unique per tenant. */
export class CreateTaxClass implements UseCase<
  CreateTaxClassInput,
  CreateTaxClassOutput,
  DomainError
> {
  private readonly deps: CreateTaxClassDeps;

  constructor(deps: CreateTaxClassDeps) {
    this.deps = deps;
  }

  async execute(input: CreateTaxClassInput): Promise<Result<CreateTaxClassOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<CreateTaxClassOutput, DomainError>>(async (tx) => {
      const normalizedCode = input.code.trim().toLowerCase();
      const existing = await this.deps.taxClasses.findByCode(normalizedCode, tx);
      if (existing !== null) {
        return err(new ConflictError("A tax class with this code already exists"));
      }
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const taxClass = TaxClass.create(
        id,
        input.code,
        input.name,
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      if (!taxClass.ok) return err(taxClass.error);
      await this.deps.taxClasses.save(taxClass.value, tx);
      return ok({ id: id.toString() });
    });
  }
}
