import type { UseCase } from "@platform/application";
import type { IdGenerator } from "@platform/contracts";
import { isDomainError, Money, ProductRef, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { CartRepository } from "../domain/cart-repository";
import { Quantity } from "../domain/value-objects/quantity";

export interface ReplaceVariantInput {
  readonly cartId: string;
  readonly oldProductId: string;
  readonly newProductId: string;
  readonly quantity: number;
  readonly unitPriceAmountMinor: number;
  readonly currency: string;
  readonly inventorySnapshot?: number;
  readonly metadata?: Record<string, string>;
}

export interface ReplaceVariantOutput {
  readonly cartId: string;
}

export interface ReplaceVariantDeps {
  readonly carts: CartRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
}

/** Swaps a cart line's variant for another, capturing fresh caller-supplied snapshots. */
export class ReplaceVariant implements UseCase<
  ReplaceVariantInput,
  ReplaceVariantOutput,
  DomainError
> {
  private readonly deps: ReplaceVariantDeps;

  constructor(deps: ReplaceVariantDeps) {
    this.deps = deps;
  }

  async execute(input: ReplaceVariantInput): Promise<Result<ReplaceVariantOutput, DomainError>> {
    const newProductRef = ProductRef.create(input.newProductId);
    if (!newProductRef.ok) return err(newProductRef.error);
    const quantity = Quantity.create(input.quantity);
    if (!quantity.ok) return err(quantity.error);
    const unitPrice = Money.create(input.unitPriceAmountMinor, input.currency);
    if (!unitPrice.ok) return err(unitPrice.error);

    return this.deps.unitOfWork.run<Result<ReplaceVariantOutput, DomainError>>(async (tx) => {
      const cart = await this.deps.carts.findById(input.cartId, tx);
      if (cart === null) return err(new NotFoundError("Cart not found"));
      try {
        cart.replaceItemVariant(
          input.oldProductId,
          newProductRef.value,
          quantity.value,
          {
            unitPrice: unitPrice.value,
            ...(input.inventorySnapshot !== undefined
              ? { inventorySnapshot: input.inventorySnapshot }
              : {}),
            ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
          },
          UniqueEntityId.from(this.deps.idGenerator.generate()),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.carts.save(cart, tx);
      return ok({ cartId: cart.id.toString() });
    });
  }
}
