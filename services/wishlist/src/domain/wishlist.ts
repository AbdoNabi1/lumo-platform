import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { WishlistTransitioned, type WishlistEventName } from "./events/wishlist-transitioned.event";
import { type WishlistItem } from "./value-objects/wishlist-item";
import { canTransitionWishlist, WishlistStatus, type WishlistStatusValue } from "./value-objects/wishlist-status";

interface WishlistProps {
  readonly customerRef: string;
  name: string;
  readonly items: WishlistItem[];
  shared: boolean;
  shareToken: string | null;
  status: WishlistStatus;
}

/**
 * The wishlist aggregate — a customer's saved products (favorites / save-for-later). It stores product
 * REFERENCES only; it never owns product data (Catalog does) and never modifies the cart directly — moving an
 * item to the cart emits an event and the application layer requests the add through the Cart port.
 */
export class Wishlist extends AggregateRoot<WishlistProps> {
  static create(id: UniqueEntityId, customerRef: string, name: string, eventId: string, occurredAt: Date): Wishlist {
    if (customerRef.trim().length === 0) throw new BusinessRuleError("A wishlist needs a customer reference");
    const wishlist = new Wishlist({ customerRef, name: name.trim().length > 0 ? name : "My Wishlist", items: [], shared: false, shareToken: null, status: WishlistStatus.active() }, id);
    wishlist.emit("wishlist.wishlist.created", eventId, occurredAt);
    return wishlist;
  }

  /** Rebuilds a persisted wishlist — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    base: { readonly customerRef: string; readonly name: string; readonly shared: boolean; readonly shareToken: string | null; readonly status: WishlistStatus; readonly version: number },
    extras: { readonly items?: readonly WishlistItem[] } = {},
  ): Wishlist {
    return new Wishlist({ customerRef: base.customerRef, name: base.name, items: [...(extras.items ?? [])], shared: base.shared, shareToken: base.shareToken, status: base.status }, id, base.version);
  }

  /** Adds a saved item. **Idempotent** by product+variant — a duplicate add is a no-op (returns false). */
  addItem(item: WishlistItem, eventId: string, occurredAt: Date): boolean {
    this.requireActive();
    if (this.props.items.some((i) => i.key === item.key)) return false;
    this.props.items.push(item);
    this.emit("wishlist.item.added", eventId, occurredAt, item.productRef);
    return true;
  }

  /** Removes a saved item by product+variant. Returns whether an item was removed. */
  removeItem(productRef: string, variantRef: string | undefined, eventId: string, occurredAt: Date): boolean {
    const key = `${productRef}::${variantRef ?? ""}`;
    const index = this.props.items.findIndex((i) => i.key === key);
    if (index < 0) return false;
    this.props.items.splice(index, 1);
    this.emit("wishlist.item.removed", eventId, occurredAt, productRef);
    return true;
  }

  /**
   * Moves an item to the cart — removes it from the wishlist and emits `item.moved_to_cart`. Wishlist NEVER
   * modifies the cart itself; the application layer requests the add through the Cart port.
   */
  moveToCart(productRef: string, variantRef: string | undefined, eventId: string, occurredAt: Date): void {
    const key = `${productRef}::${variantRef ?? ""}`;
    const index = this.props.items.findIndex((i) => i.key === key);
    if (index < 0) throw new BusinessRuleError("Wishlist has no such item to move");
    this.props.items.splice(index, 1);
    this.emit("wishlist.item.moved_to_cart", eventId, occurredAt, productRef);
  }

  /** Shares the wishlist under an opaque token (for a share link). */
  share(shareToken: string, eventId: string, occurredAt: Date): void {
    this.requireActive();
    this.props.shared = true;
    this.props.shareToken = shareToken;
    this.emit("wishlist.wishlist.shared", eventId, occurredAt);
  }

  unshare(eventId: string, occurredAt: Date): void {
    this.props.shared = false;
    this.props.shareToken = null;
    this.emit("wishlist.wishlist.unshared", eventId, occurredAt);
  }

  archive(eventId: string, occurredAt: Date): void { this.apply("archived", "wishlist.wishlist.archived", eventId, occurredAt); }

  get customerRef(): string { return this.props.customerRef; }
  get name(): string { return this.props.name; }
  get items(): readonly WishlistItem[] { return this.props.items; }
  get shared(): boolean { return this.props.shared; }
  get shareToken(): string | null { return this.props.shareToken; }
  get status(): WishlistStatus { return this.props.status; }

  private requireActive(): void {
    if (this.props.status.value !== "active") throw new BusinessRuleError("Wishlist is not active");
  }

  private apply(to: WishlistStatusValue, event: WishlistEventName, eventId: string, occurredAt: Date): void {
    if (!canTransitionWishlist(this.props.status.value, to)) {
      throw new BusinessRuleError(`Wishlist cannot transition from "${this.props.status.value}" to "${to}"`);
    }
    this.props.status = WishlistStatus.from(to);
    this.emit(event, eventId, occurredAt);
  }

  private emit(event: WishlistEventName, eventId: string, occurredAt: Date, productRef?: string): void {
    this.addDomainEvent(
      new WishlistTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        { wishlistId: this.id.toString(), customerRef: this.props.customerRef, event, status: this.props.status.value, itemCount: this.props.items.length, ...(productRef !== undefined ? { productRef } : {}) },
      ),
    );
  }
}
