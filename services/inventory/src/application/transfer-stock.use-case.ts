import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, ProductRef } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError, ValidationError } from "@platform/utils";
import type { InventoryItemRepository } from "../domain/inventory-item-repository";
import { Quantity } from "../domain/value-objects/quantity";
import { WarehouseId } from "../domain/value-objects/warehouse-id";

export interface TransferStockInput {
  readonly productId: string;
  readonly fromWarehouseId: string;
  readonly toWarehouseId: string;
  readonly quantity: number;
}

export interface TransferStockOutput {
  readonly fromAvailable: number;
  readonly toAvailable: number;
}

export interface TransferStockDeps {
  readonly items: InventoryItemRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/**
 * Moves available stock between two warehouses for the same product, in a single transaction: the
 * source's out-leg removes available on-hand; the destination's in-leg receives it. Reserved stock is
 * never transferred. Both items must already exist. Stock math stays inside Inventory.
 */
export class TransferStock implements UseCase<
  TransferStockInput,
  TransferStockOutput,
  DomainError
> {
  private readonly deps: TransferStockDeps;

  constructor(deps: TransferStockDeps) {
    this.deps = deps;
  }

  async execute(input: TransferStockInput): Promise<Result<TransferStockOutput, DomainError>> {
    const product = ProductRef.create(input.productId);
    if (!product.ok) return err(product.error);
    const from = WarehouseId.create(input.fromWarehouseId);
    if (!from.ok) return err(from.error);
    const to = WarehouseId.create(input.toWarehouseId);
    if (!to.ok) return err(to.error);
    const quantity = Quantity.create(input.quantity);
    if (!quantity.ok) return err(quantity.error);
    if (from.value.value === to.value.value) {
      return err(
        new ValidationError("Invalid transfer", [
          { field: "toWarehouseId", message: "must differ from the source warehouse" },
        ]),
      );
    }

    return this.deps.unitOfWork.run<Result<TransferStockOutput, DomainError>>(async (tx) => {
      const source = await this.deps.items.findByProductAndWarehouse(
        product.value.value,
        from.value.value,
        tx,
      );
      if (source === null) return err(new NotFoundError("Source inventory item not found"));
      const destination = await this.deps.items.findByProductAndWarehouse(
        product.value.value,
        to.value.value,
        tx,
      );
      if (destination === null) {
        return err(new NotFoundError("Destination inventory item not found"));
      }

      try {
        source.transferOut(quantity.value, this.deps.idGenerator.generate(), this.deps.clock.now());
        destination.transferIn(
          quantity.value,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.items.save(source, tx);
      await this.deps.items.save(destination, tx);
      return ok({
        fromAvailable: source.stockLevel.available,
        toAvailable: destination.stockLevel.available,
      });
    });
  }
}
