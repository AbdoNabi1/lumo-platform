import type { AbandonCart, AbandonCartInput } from "../application/abandon-cart.use-case";
import type { AddItem, AddItemInput } from "../application/add-item.use-case";
import type {
  ChangeItemQuantity,
  ChangeItemQuantityInput,
} from "../application/change-item-quantity.use-case";
import type { CheckOutCart, CheckOutCartInput } from "../application/check-out-cart.use-case";
import type { CreateCart, CreateCartInput } from "../application/create-cart.use-case";
import type { RemoveItem, RemoveItemInput } from "../application/remove-item.use-case";
import { type ControllerResponse, present } from "./presenter";

export interface CartControllerDeps {
  readonly createCart: CreateCart;
  readonly addItem: AddItem;
  readonly removeItem: RemoveItem;
  readonly changeItemQuantity: ChangeItemQuantity;
  readonly checkOutCart: CheckOutCart;
  readonly abandonCart: AbandonCart;
}

/** Framework-agnostic interface boundary for cart use-cases (no HTTP server). */
export class CartController {
  private readonly deps: CartControllerDeps;

  constructor(deps: CartControllerDeps) {
    this.deps = deps;
  }

  async create(input: CreateCartInput): Promise<ControllerResponse> {
    return present(await this.deps.createCart.execute(input), 201);
  }

  async add(input: AddItemInput): Promise<ControllerResponse> {
    return present(await this.deps.addItem.execute(input), 200);
  }

  async remove(input: RemoveItemInput): Promise<ControllerResponse> {
    return present(await this.deps.removeItem.execute(input), 200);
  }

  async changeQuantity(input: ChangeItemQuantityInput): Promise<ControllerResponse> {
    return present(await this.deps.changeItemQuantity.execute(input), 200);
  }

  async checkOut(input: CheckOutCartInput): Promise<ControllerResponse> {
    return present(await this.deps.checkOutCart.execute(input), 200);
  }

  async abandon(input: AbandonCartInput): Promise<ControllerResponse> {
    return present(await this.deps.abandonCart.execute(input), 200);
  }
}
