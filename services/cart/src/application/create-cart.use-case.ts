import type { UseCase } from "@platform/application";
import type { IdGenerator } from "@platform/contracts";
import { isDomainError, Money, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, ValidationError } from "@platform/utils";
import { Cart } from "../domain/cart";
import type { CartRepository } from "../domain/cart-repository";

export interface CreateCartInput {
  /** Customer owner (a customer cart). Provide this OR `sessionRef` (a guest cart). */
  readonly customerRef?: string;
  /** Guest session owner (a guest cart). */
  readonly sessionRef?: string;
  readonly currency: string;
}

export interface CreateCartOutput {
  readonly cartId: string;
}

export interface CreateCartDeps {
  readonly carts: CartRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
}

/** Opens a new, empty active cart — guest (`sessionRef`) or customer (`customerRef`). */
export class CreateCart implements UseCase<CreateCartInput, CreateCartOutput, DomainError> {
  private readonly deps: CreateCartDeps;

  constructor(deps: CreateCartDeps) {
    this.deps = deps;
  }

  async execute(input: CreateCartInput): Promise<Result<CreateCartOutput, DomainError>> {
    const hasCustomer = input.customerRef !== undefined && input.customerRef.trim().length > 0;
    const hasSession = input.sessionRef !== undefined && input.sessionRef.trim().length > 0;
    if (!hasCustomer && !hasSession) {
      return err(
        new ValidationError("Invalid cart", [
          {
            field: "owner",
            message: "provide a customerRef (customer cart) or sessionRef (guest cart)",
          },
        ]),
      );
    }
    // Reuse Money's currency validation (ISO-4217) without introducing a separate VO.
    const currency = Money.create(0, input.currency);
    if (!currency.ok) return err(currency.error);

    return this.deps.unitOfWork.run<Result<CreateCartOutput, DomainError>>(async (tx) => {
      let cart: Cart;
      try {
        cart = Cart.create(UniqueEntityId.from(this.deps.idGenerator.generate()), {
          ...(hasCustomer ? { customerRef: input.customerRef } : {}),
          ...(hasSession ? { sessionRef: input.sessionRef } : {}),
          currency: input.currency,
        });
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.carts.save(cart, tx);
      return ok({ cartId: cart.id.toString() });
    });
  }
}
