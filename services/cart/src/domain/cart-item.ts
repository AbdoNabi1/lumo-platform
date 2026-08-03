import { Entity, type Money, type ProductRef, type UniqueEntityId } from "@platform/domain";
import type { Quantity } from "./value-objects/quantity";

/** Caller-supplied snapshots captured when the line was added. Cart stores them; it computes nothing. */
export interface CartItemSnapshots {
  /** Unit price snapshot (from Pricing — the source of truth for prices). */
  readonly unitPrice: Money;
  /** Optional available-stock snapshot (from Inventory — the source of truth for stock). */
  readonly inventorySnapshot?: number;
  /** Optional free-form line metadata (gift note, personalization, etc.). */
  readonly metadata?: Readonly<Record<string, string>>;
}

interface CartItemProps {
  readonly productRef: ProductRef;
  quantity: Quantity;
  readonly unitPrice: Money;
  readonly inventorySnapshot?: number;
  readonly metadata?: Readonly<Record<string, string>>;
}

/**
 * A single cart line: a product reference, a quantity, and caller-supplied snapshots (unit price from
 * Pricing, available stock from Inventory, plus optional metadata). The line performs NO pricing or
 * inventory calculation — it only holds the references and the snapshots it was given.
 */
export class CartItem extends Entity<CartItemProps> {
  static create(
    id: UniqueEntityId,
    productRef: ProductRef,
    quantity: Quantity,
    snapshots: CartItemSnapshots,
  ): CartItem {
    return new CartItem(
      {
        productRef,
        quantity,
        unitPrice: snapshots.unitPrice,
        inventorySnapshot: snapshots.inventorySnapshot,
        metadata: snapshots.metadata,
      },
      id,
    );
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

  get inventorySnapshot(): number | undefined {
    return this.props.inventorySnapshot;
  }

  get metadata(): Readonly<Record<string, string>> | undefined {
    return this.props.metadata;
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
