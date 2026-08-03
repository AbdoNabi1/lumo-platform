import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { Cart } from "../domain/cart";
import type { CartRepository } from "../domain/cart-repository";

export interface CartActionInput {
  readonly cartId: string;
}
export interface CartActionOutput {
  readonly cartId: string;
  readonly status: string;
}

export interface CartLifecycleDeps {
  readonly carts: CartRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Shared "load cart → mutate → save" plumbing for the single-cart lifecycle actions. */
abstract class CartAction implements UseCase<CartActionInput, CartActionOutput, DomainError> {
  protected readonly deps: CartLifecycleDeps;
  constructor(deps: CartLifecycleDeps) {
    this.deps = deps;
  }

  protected abstract mutate(cart: Cart): void;

  async execute(input: CartActionInput): Promise<Result<CartActionOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<CartActionOutput, DomainError>>(async (tx) => {
      const cart = await this.deps.carts.findById(input.cartId, tx);
      if (cart === null) return err(new NotFoundError("Cart not found"));
      try {
        this.mutate(cart);
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.carts.save(cart, tx);
      return ok({ cartId: cart.id.toString(), status: cart.status });
    });
  }
}

/** Locks a cart for checkout (frozen). Emits `cart.locked`. */
export class LockCart extends CartAction {
  protected mutate(cart: Cart): void {
    cart.lock(this.deps.idGenerator.generate(), this.deps.clock.now());
  }
}

/** Releases a checkout lock. */
export class UnlockCart extends CartAction {
  protected mutate(cart: Cart): void {
    cart.unlock();
  }
}

/** Parks a cart for later (save for later). Emits `cart.saved`. */
export class SaveCartForLater extends CartAction {
  protected mutate(cart: Cart): void {
    cart.saveForLater(this.deps.idGenerator.generate(), this.deps.clock.now());
  }
}

/** Restores a saved cart to editable. */
export class RestoreCart extends CartAction {
  protected mutate(cart: Cart): void {
    cart.restore();
  }
}

/** Expires a cart (TTL breach). Emits `cart.expired`. */
export class ExpireCart extends CartAction {
  protected mutate(cart: Cart): void {
    cart.expire(this.deps.idGenerator.generate(), this.deps.clock.now());
  }
}

/** Empties a cart (keeps it active). */
export class ClearCart extends CartAction {
  protected mutate(cart: Cart): void {
    cart.clear();
  }
}
