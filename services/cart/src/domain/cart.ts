import {
  AggregateRoot,
  BusinessRuleError,
  isValidCurrencyCode,
  Money,
  type ProductRef,
  type UniqueEntityId,
} from "@platform/domain";
import { CartItem } from "./cart-item";
import { CartAbandoned } from "./events/cart-abandoned.event";
import { CartCheckedOut } from "./events/cart-checked-out.event";
import type { Quantity } from "./value-objects/quantity";

export type CartStatus = "active" | "checked_out" | "abandoned";

interface CartProps {
  readonly customerRef: string;
  readonly currency: string;
  status: CartStatus;
  readonly items: CartItem[];
}

/**
 * A customer's live cart. Holds lines (each with a unit-price snapshot), enforces a single currency,
 * and raises `cart.checked_out` / `cart.abandoned` on lifecycle transitions. Pricing/Inventory are
 * never imported: products are referenced by id and the unit price is supplied by the caller.
 */
export class Cart extends AggregateRoot<CartProps> {
  static create(id: UniqueEntityId, customerRef: string, currency: string): Cart {
    if (!isValidCurrencyCode(currency)) {
      throw new BusinessRuleError(`Invalid cart currency "${currency}"`);
    }
    return new Cart({ customerRef, currency, status: "active", items: [] }, id);
  }

  /**
   * Rebuilds a persisted cart exactly as stored — no domain events raised, persisted `version`
   * carried for optimistic locking (ADR-0003, G-12).
   */
  static reconstitute(
    id: UniqueEntityId,
    customerRef: string,
    currency: string,
    status: CartStatus,
    items: readonly CartItem[],
    version: number,
  ): Cart {
    return new Cart({ customerRef, currency, status, items: [...items] }, id, version);
  }

  addItem(
    itemId: UniqueEntityId,
    productRef: ProductRef,
    quantity: Quantity,
    unitPrice: Money,
  ): void {
    this.ensureActive();
    if (unitPrice.currency !== this.props.currency) {
      throw new BusinessRuleError("Item currency does not match the cart currency");
    }
    const existing = this.props.items.find((i) => i.productRef.value === productRef.value);
    if (existing !== undefined) {
      existing.increaseBy(quantity);
      return;
    }
    this.props.items.push(CartItem.create(itemId, productRef, quantity, unitPrice));
  }

  removeItem(productId: string): void {
    this.ensureActive();
    const item = this.props.items.find((i) => i.productRef.value === productId);
    if (item === undefined) {
      throw new BusinessRuleError("Item not found in cart");
    }
    this.props.items.splice(this.props.items.indexOf(item), 1);
  }

  changeItemQuantity(productId: string, quantity: Quantity): void {
    this.ensureActive();
    const item = this.props.items.find((i) => i.productRef.value === productId);
    if (item === undefined) {
      throw new BusinessRuleError("Item not found in cart");
    }
    item.changeQuantityTo(quantity);
  }

  checkOut(eventId: string, occurredAt: Date): void {
    this.ensureActive();
    if (this.props.items.length === 0) {
      throw new BusinessRuleError("Cannot check out an empty cart");
    }
    this.props.status = "checked_out";
    const total = this.totalAmount();
    this.addDomainEvent(
      new CartCheckedOut(
        { eventId, aggregateId: this.id, occurredAt },
        {
          customerRef: this.props.customerRef,
          currency: this.props.currency,
          totalAmountMinor: total.amountMinor,
          lineCount: this.props.items.length,
        },
      ),
    );
  }

  abandon(eventId: string, occurredAt: Date): void {
    this.ensureActive();
    this.props.status = "abandoned";
    this.addDomainEvent(
      new CartAbandoned(
        { eventId, aggregateId: this.id, occurredAt },
        { customerRef: this.props.customerRef, lineCount: this.props.items.length },
      ),
    );
  }

  totalAmount(): Money {
    return this.props.items.reduce(
      (acc, item) => acc.plus(item.lineTotal),
      Money.zero(this.props.currency),
    );
  }

  get customerRef(): string {
    return this.props.customerRef;
  }

  get currency(): string {
    return this.props.currency;
  }

  get status(): CartStatus {
    return this.props.status;
  }

  get items(): readonly CartItem[] {
    return this.props.items;
  }

  private ensureActive(): void {
    if (this.props.status !== "active") {
      throw new BusinessRuleError(`Cart is ${this.props.status} and can no longer be modified`);
    }
  }
}
