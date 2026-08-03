import {
  AggregateRoot,
  BusinessRuleError,
  isValidCurrencyCode,
  Money,
  type ProductRef,
  type UniqueEntityId,
} from "@platform/domain";
import { CartItem, type CartItemSnapshots } from "./cart-item";
import { CartAbandoned } from "./events/cart-abandoned.event";
import { CartCheckedOut } from "./events/cart-checked-out.event";
import { CartExpired } from "./events/cart-expired.event";
import { CartLocked } from "./events/cart-locked.event";
import { CartMerged } from "./events/cart-merged.event";
import { CartSaved } from "./events/cart-saved.event";
import type { Quantity } from "./value-objects/quantity";

/**
 * Cart lifecycle. `active` accepts edits; `locked` freezes it during checkout; `saved` parks it (save
 * for later); the rest are terminal-ish. Only `active` is editable.
 */
export type CartStatus = "active" | "locked" | "saved" | "checked_out" | "abandoned" | "expired";

export interface NewCart {
  /** Customer owner (a customer cart). Omit for a guest cart. */
  readonly customerRef?: string;
  /** Guest session owner (a guest cart). Omit for a customer cart. */
  readonly sessionRef?: string;
  readonly currency: string;
}

interface CartProps {
  customerRef?: string;
  readonly sessionRef?: string;
  readonly currency: string;
  status: CartStatus;
  readonly items: CartItem[];
}

/**
 * A shopping cart — guest (session-bound) or customer-bound. Holds lines, each carrying caller-supplied
 * snapshots (unit price from Pricing, stock from Inventory). Cart orchestrates references + snapshots and
 * its own lifecycle ONLY: it never imports Pricing/Inventory, never reserves stock, and never computes
 * taxes/shipping/checkout totals. Raises lifecycle events (`cart.*`).
 */
export class Cart extends AggregateRoot<CartProps> {
  static create(id: UniqueEntityId, params: NewCart): Cart {
    if (!isValidCurrencyCode(params.currency)) {
      throw new BusinessRuleError(`Invalid cart currency "${params.currency}"`);
    }
    if (
      (params.customerRef === undefined || params.customerRef.trim().length === 0) &&
      (params.sessionRef === undefined || params.sessionRef.trim().length === 0)
    ) {
      throw new BusinessRuleError("A cart needs a customer or a guest session owner");
    }
    return new Cart(
      {
        customerRef: params.customerRef,
        sessionRef: params.sessionRef,
        currency: params.currency,
        status: "active",
        items: [],
      },
      id,
    );
  }

  /** Rebuilds a persisted cart — no events, persisted `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    customerRef: string | undefined,
    sessionRef: string | undefined,
    currency: string,
    status: CartStatus,
    items: readonly CartItem[],
    version: number,
  ): Cart {
    return new Cart({ customerRef, sessionRef, currency, status, items: [...items] }, id, version);
  }

  // ---- items ----

  addItem(
    itemId: UniqueEntityId,
    productRef: ProductRef,
    quantity: Quantity,
    snapshots: CartItemSnapshots,
  ): void {
    this.ensureActive();
    this.assertCurrency(snapshots.unitPrice);
    const existing = this.props.items.find((i) => i.productRef.value === productRef.value);
    if (existing !== undefined) {
      existing.increaseBy(quantity);
      return;
    }
    this.props.items.push(CartItem.create(itemId, productRef, quantity, snapshots));
  }

  removeItem(productId: string): void {
    this.ensureActive();
    this.props.items.splice(this.indexOfItem(productId), 1);
  }

  changeItemQuantity(productId: string, quantity: Quantity): void {
    this.ensureActive();
    this.props.items[this.indexOfItem(productId)]?.changeQuantityTo(quantity);
  }

  /** Swaps a line's variant for another, capturing fresh snapshots. Removes the old, adds the new. */
  replaceItemVariant(
    oldProductId: string,
    newProductRef: ProductRef,
    quantity: Quantity,
    snapshots: CartItemSnapshots,
    itemId: UniqueEntityId,
  ): void {
    this.ensureActive();
    this.assertCurrency(snapshots.unitPrice);
    const index = this.indexOfItem(oldProductId);
    if (this.props.items.some((i) => i.productRef.value === newProductRef.value)) {
      throw new BusinessRuleError("The replacement variant is already in the cart");
    }
    this.props.items.splice(index, 1, CartItem.create(itemId, newProductRef, quantity, snapshots));
  }

  /** Empties the cart (keeps it active). */
  clear(): void {
    this.ensureActive();
    this.props.items.length = 0;
  }

  // ---- ownership: guest → customer ----

  /** Binds a guest cart to a customer (part of a guest→customer merge). */
  assignCustomer(customerRef: string): void {
    if (customerRef.trim().length === 0) {
      throw new BusinessRuleError("customerRef must not be empty");
    }
    if (this.props.customerRef !== undefined) {
      throw new BusinessRuleError("Cart already belongs to a customer");
    }
    this.props.customerRef = customerRef;
  }

  /**
   * Merges another cart's lines into this one (guest → customer). Same-product lines accumulate; the
   * source cart is left for the caller to abandon. Raises `cart.merged`.
   */
  merge(source: Cart, eventId: string, occurredAt: Date): void {
    this.ensureActive();
    if (source.currency !== this.props.currency) {
      throw new BusinessRuleError("Cannot merge carts of different currencies");
    }
    for (const item of source.items) {
      const existing = this.props.items.find((i) => i.productRef.value === item.productRef.value);
      if (existing !== undefined) {
        existing.increaseBy(item.quantity);
      } else {
        this.props.items.push(
          CartItem.create(item.id, item.productRef, item.quantity, {
            unitPrice: item.unitPrice,
            ...(item.inventorySnapshot !== undefined
              ? { inventorySnapshot: item.inventorySnapshot }
              : {}),
            ...(item.metadata !== undefined ? { metadata: item.metadata } : {}),
          }),
        );
      }
    }
    this.addDomainEvent(
      new CartMerged(
        { eventId, aggregateId: this.id, occurredAt },
        { sourceCartId: source.id.toString(), lineCount: this.props.items.length },
      ),
    );
  }

  // ---- lifecycle ----

  /** Locks the cart during checkout (frozen — no edits). */
  lock(eventId: string, occurredAt: Date): void {
    this.ensureActive();
    this.props.status = "locked";
    this.addDomainEvent(
      new CartLocked({ eventId, aggregateId: this.id, occurredAt }, { ownerRef: this.ownerRef() }),
    );
  }

  /** Releases a checkout lock, back to editable. */
  unlock(): void {
    if (this.props.status !== "locked") {
      throw new BusinessRuleError("Only a locked cart can be unlocked");
    }
    this.props.status = "active";
  }

  /** Parks the cart for later (save for later). */
  saveForLater(eventId: string, occurredAt: Date): void {
    this.ensureActive();
    this.props.status = "saved";
    this.addDomainEvent(
      new CartSaved({ eventId, aggregateId: this.id, occurredAt }, { ownerRef: this.ownerRef() }),
    );
  }

  /** Restores a saved cart to editable. */
  restore(): void {
    if (this.props.status !== "saved") {
      throw new BusinessRuleError("Only a saved cart can be restored");
    }
    this.props.status = "active";
  }

  /** Expires the cart (TTL breach). Raises `cart.expired`. */
  expire(eventId: string, occurredAt: Date): void {
    if (this.props.status === "checked_out") {
      throw new BusinessRuleError("A checked-out cart cannot expire");
    }
    this.props.status = "expired";
    this.addDomainEvent(
      new CartExpired(
        { eventId, aggregateId: this.id, occurredAt },
        { ownerRef: this.ownerRef(), lineCount: this.props.items.length },
      ),
    );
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
          customerRef: this.ownerRef(),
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
        { customerRef: this.ownerRef(), lineCount: this.props.items.length },
      ),
    );
  }

  /** A subtotal of the stored price snapshots — NOT a checkout total (no tax/shipping/discounts). */
  totalAmount(): Money {
    return this.props.items.reduce(
      (acc, item) => acc.plus(item.lineTotal),
      Money.zero(this.props.currency),
    );
  }

  get customerRef(): string | undefined {
    return this.props.customerRef;
  }
  get sessionRef(): string | undefined {
    return this.props.sessionRef;
  }
  get isGuest(): boolean {
    return this.props.customerRef === undefined;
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

  private ownerRef(): string {
    return this.props.customerRef ?? this.props.sessionRef ?? "";
  }

  private assertCurrency(unitPrice: Money): void {
    if (unitPrice.currency !== this.props.currency) {
      throw new BusinessRuleError("Item currency does not match the cart currency");
    }
  }

  private indexOfItem(productId: string): number {
    const index = this.props.items.findIndex((i) => i.productRef.value === productId);
    if (index === -1) {
      throw new BusinessRuleError("Item not found in cart");
    }
    return index;
  }

  private ensureActive(): void {
    if (this.props.status !== "active") {
      throw new BusinessRuleError(`Cart is ${this.props.status} and can no longer be modified`);
    }
  }
}
