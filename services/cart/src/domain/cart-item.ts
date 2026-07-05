import { Entity, type Money, type ProductRef, type UniqueEntityId } from "@platform/domain";
import type { Quantity } from "./value-objects/quantity";

interface CartItemProps {
  readonly productRef: ProductRef;
  quantity: Quantity;
  /** Unit price snapshot captured when the line was added (caller-supplied; from Pricing). */
  readonly unitPrice: Money;
}

/** A single cart line: a product reference, a quantity, and a unit-price snapshot. */
export class CartItem extends Entity<CartItemProps> {
  static create(
    id: UniqueEntityId,
    productRef: ProductRef,
    quantity: Quantity,
    unitPrice: Money,
  ): CartItem {
    return new CartItem({ productRef, quantity, unitPrice }, id);
  }

  get productRef(): ProductRef {
    return this.props.productRef;
  }

  get quantity(): Quantity {
    return this.props.quantity;
  }

  get unitPrice(): Money {
    return this.props.unitPrice;
  }

  get lineTotal(): Money {
    return this.props.unitPrice.times(this.props.quantity.value);
  }

  increaseBy(quantity: Quantity): void {
    this.props.quantity = this.props.quantity.add(quantity);
  }

  changeQuantityTo(quantity: Quantity): void {
    this.props.quantity = quantity;
  }
}
