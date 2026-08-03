import type {
  AddItem,
  AddItemInput,
  ArchiveWishlist,
  CreateWishlist,
  CreateWishlistInput,
  MoveToCart,
  MoveToCartInput,
  RemoveItem,
  RemoveItemInput,
  ShareWishlist,
  ShareWishlistInput,
  WishlistRef,
} from "../application/wishlist.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface WishlistControllerDeps {
  readonly createWishlist: CreateWishlist;
  readonly addItem: AddItem;
  readonly removeItem: RemoveItem;
  readonly moveToCart: MoveToCart;
  readonly shareWishlist: ShareWishlist;
  readonly archiveWishlist: ArchiveWishlist;
}

/** Framework-agnostic interface boundary for wishlist use-cases (no HTTP server). */
export class WishlistController {
  private readonly deps: WishlistControllerDeps;

  constructor(deps: WishlistControllerDeps) {
    this.deps = deps;
  }

  async create(input: CreateWishlistInput): Promise<ControllerResponse> {
    return present(await this.deps.createWishlist.execute(input), 201);
  }
  async addItem(input: AddItemInput): Promise<ControllerResponse> {
    return present(await this.deps.addItem.execute(input), 200);
  }
  async removeItem(input: RemoveItemInput): Promise<ControllerResponse> {
    return present(await this.deps.removeItem.execute(input), 200);
  }
  async moveToCart(input: MoveToCartInput): Promise<ControllerResponse> {
    return present(await this.deps.moveToCart.execute(input), 200);
  }
  async share(input: ShareWishlistInput): Promise<ControllerResponse> {
    return present(await this.deps.shareWishlist.execute(input), 200);
  }
  async archive(input: WishlistRef): Promise<ControllerResponse> {
    return present(await this.deps.archiveWishlist.execute(input), 200);
  }
}
