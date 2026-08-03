import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { ConflictError, type DomainError, NotFoundError } from "@platform/utils";
import type { WarehouseRepository } from "../domain/warehouse-repository";
import { Warehouse } from "../domain/warehouse";

export interface WarehouseUseCaseDeps {
  readonly warehouses: WarehouseRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface RegisterWarehouseInput {
  readonly code: string;
  readonly name: string;
}
export interface WarehouseOutput {
  readonly warehouseId: string;
}

/** Registers a warehouse (stock location). `code` is the natural key and must be unique per tenant. */
export class RegisterWarehouse implements UseCase<
  RegisterWarehouseInput,
  WarehouseOutput,
  DomainError
> {
  private readonly deps: WarehouseUseCaseDeps;
  constructor(deps: WarehouseUseCaseDeps) {
    this.deps = deps;
  }

  async execute(input: RegisterWarehouseInput): Promise<Result<WarehouseOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<WarehouseOutput, DomainError>>(async (tx) => {
      const normalizedCode = input.code.trim().toLowerCase();
      const existing = await this.deps.warehouses.findByCode(normalizedCode, tx);
      if (existing !== null) {
        return err(new ConflictError("A warehouse with this code already exists"));
      }
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const warehouse = Warehouse.register(
        id,
        input.code,
        input.name,
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      if (!warehouse.ok) return err(warehouse.error);
      await this.deps.warehouses.save(warehouse.value, tx);
      return ok({ warehouseId: id.toString() });
    });
  }
}

export interface DeactivateWarehouseInput {
  readonly warehouseId: string;
}

/** Deactivates a warehouse (terminal). */
export class DeactivateWarehouse implements UseCase<
  DeactivateWarehouseInput,
  WarehouseOutput,
  DomainError
> {
  private readonly deps: WarehouseUseCaseDeps;
  constructor(deps: WarehouseUseCaseDeps) {
    this.deps = deps;
  }

  async execute(input: DeactivateWarehouseInput): Promise<Result<WarehouseOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<WarehouseOutput, DomainError>>(async (tx) => {
      const warehouse = await this.deps.warehouses.findById(input.warehouseId, tx);
      if (warehouse === null) return err(new NotFoundError("Warehouse not found"));
      const deactivated = warehouse.deactivate(
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      if (!deactivated.ok) return err(deactivated.error);
      await this.deps.warehouses.save(warehouse, tx);
      return ok({ warehouseId: input.warehouseId });
    });
  }
}
