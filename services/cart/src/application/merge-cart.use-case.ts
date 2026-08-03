import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { CartRepository } from "../domain/cart-repository";

export interface MergeGuestCartInput {
  readonly customerCartId: string;
  readonly guestCartId: string;
  /** Optional: bind the customer cart to this customer as part of the merge (guest → customer). */
  readonly customerRef?: string;
}

export interface MergeGuestCartOutput {
  readonly cartId: string;
  readonly lineCount: number;
}

export interface MergeGuestCartDeps {
  readonly carts: CartRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/**
 * Merges a guest cart's lines into a customer cart (guest → customer), then abandons the guest cart.
 * Cart only moves references + snapshots — no pricing/inventory recomputation.
 */
export class MergeGuestCart implements UseCase<
  MergeGuestCartInput,
  MergeGuestCartOutput,
  DomainError
> {
  private readonly deps: MergeGuestCartDeps;

  constructor(deps: MergeGuestCartDeps) {
    this.deps = deps;
  }

  async execute(input: MergeGuestCartInput): Promise<Result<MergeGuestCartOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<MergeGuestCartOutput, DomainError>>(async (tx) => {
      const customerCart = await this.deps.carts.findById(input.customerCartId, tx);
      if (customerCart === null) return err(new NotFoundError("Customer cart not found"));
      const guestCart = await this.deps.carts.findById(input.guestCartId, tx);
      if (guestCart === null) return err(new NotFoundError("Guest cart not found"));

      try {
        if (input.customerRef !== undefined && customerCart.customerRef === undefined) {
          customerCart.assignCustomer(input.customerRef);
        }
        customerCart.merge(guestCart, this.deps.idGenerator.generate(), this.deps.clock.now());
        guestCart.abandon(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.carts.save(customerCart, tx);
      await this.deps.carts.save(guestCart, tx);
      return ok({ cartId: customerCart.id.toString(), lineCount: customerCart.items.length });
    });
  }
}
