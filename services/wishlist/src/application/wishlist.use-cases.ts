import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import { Wishlist } from "../domain/wishlist";
import type { WishlistRepository } from "../domain/wishlist-repository";
import { WishlistItem } from "../domain/value-objects/wishlist-item";
import type { CartPort } from "./ports";

export interface WishlistOutput {
  readonly wishlistId: string;
  readonly status: string;
  readonly itemCount: number;
}

export interface WishlistDeps {
  readonly wishlists: WishlistRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

function present(wishlist: Wishlist): WishlistOutput {
  return { wishlistId: wishlist.id.toString(), status: wishlist.status.value, itemCount: wishlist.items.length };
}

export interface CreateWishlistInput {
  readonly customerRef: string;
  readonly name?: string;
}

/** Creates a wishlist for a customer. */
export class CreateWishlist implements UseCase<CreateWishlistInput, WishlistOutput, DomainError> {
  constructor(private readonly deps: WishlistDeps) {}
  async execute(input: CreateWishlistInput): Promise<Result<WishlistOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<WishlistOutput, DomainError>>(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let wishlist: Wishlist;
      try {
        wishlist = Wishlist.create(id, input.customerRef, input.name ?? "", this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.wishlists.save(wishlist, tx);
      return ok(present(wishlist));
    });
  }
}

async function mutate(deps: WishlistDeps, wishlistId: string, apply: (w: Wishlist) => void): Promise<Result<WishlistOutput, DomainError>> {
  return deps.unitOfWork.run<Result<WishlistOutput, DomainError>>(async (tx) => {
    const wishlist = await deps.wishlists.findById(wishlistId, tx);
    if (wishlist === null) return err(new NotFoundError("Wishlist not found"));
    try {
      apply(wishlist);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.wishlists.save(wishlist, tx);
    return ok(present(wishlist));
  });
}

export interface WishlistRef {
  readonly wishlistId: string;
}
export interface AddItemInput extends WishlistRef {
  readonly productRef: string;
  readonly variantRef?: string;
  readonly note?: string;
}

/** Adds (favorites / saves-for-later) an item — idempotent by product+variant. */
export class AddItem implements UseCase<AddItemInput, WishlistOutput, DomainError> {
  constructor(private readonly deps: WishlistDeps) {}
  async execute(input: AddItemInput): Promise<Result<WishlistOutput, DomainError>> {
    const item = WishlistItem.create(input.productRef, this.deps.clock.now(), { ...(input.variantRef !== undefined ? { variantRef: input.variantRef } : {}), ...(input.note !== undefined ? { note: input.note } : {}) });
    if (!item.ok) return err(item.error);
    return mutate(this.deps, input.wishlistId, (w) => w.addItem(item.value, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface RemoveItemInput extends WishlistRef {
  readonly productRef: string;
  readonly variantRef?: string;
}

/** Removes a saved item. */
export class RemoveItem implements UseCase<RemoveItemInput, WishlistOutput, DomainError> {
  constructor(private readonly deps: WishlistDeps) {}
  async execute(input: RemoveItemInput): Promise<Result<WishlistOutput, DomainError>> {
    return mutate(this.deps, input.wishlistId, (w) => w.removeItem(input.productRef, input.variantRef, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface MoveToCartDeps extends WishlistDeps {
  readonly cart: CartPort;
}
export interface MoveToCartInput extends WishlistRef {
  readonly productRef: string;
  readonly variantRef?: string;
  readonly quantity?: number;
}

/** Moves an item to the cart — requests the add through the Cart port, then removes it from the wishlist. */
export class MoveToCart implements UseCase<MoveToCartInput, WishlistOutput, DomainError> {
  constructor(private readonly deps: MoveToCartDeps) {}
  async execute(input: MoveToCartInput): Promise<Result<WishlistOutput, DomainError>> {
    const found = await this.deps.wishlists.findById(input.wishlistId);
    if (found === null) return err(new NotFoundError("Wishlist not found"));
    await this.deps.cart.addItem({ customerRef: found.customerRef, productRef: input.productRef, ...(input.variantRef !== undefined ? { variantRef: input.variantRef } : {}), quantity: input.quantity ?? 1 });
    return mutate(this.deps, input.wishlistId, (w) => w.moveToCart(input.productRef, input.variantRef, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface ShareWishlistInput extends WishlistRef {
  readonly shared: boolean;
}

/** Shares or unshares the wishlist (a share token is minted on share). */
export class ShareWishlist implements UseCase<ShareWishlistInput, WishlistOutput, DomainError> {
  constructor(private readonly deps: WishlistDeps) {}
  async execute(input: ShareWishlistInput): Promise<Result<WishlistOutput, DomainError>> {
    return mutate(this.deps, input.wishlistId, (w) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.shared) w.share(`share-${this.deps.idGenerator.generate()}`, eventId, now);
      else w.unshare(eventId, now);
    });
  }
}

/** Archives a wishlist. */
export class ArchiveWishlist implements UseCase<WishlistRef, WishlistOutput, DomainError> {
  constructor(private readonly deps: WishlistDeps) {}
  async execute(input: WishlistRef): Promise<Result<WishlistOutput, DomainError>> {
    return mutate(this.deps, input.wishlistId, (w) => w.archive(this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}
