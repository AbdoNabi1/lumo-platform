import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { WishlistStatusValue } from "../value-objects/wishlist-status";

/** The canonical integration-event names Wishlist publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type WishlistEventName =
  | "wishlist.wishlist.created"
  | "wishlist.wishlist.shared"
  | "wishlist.wishlist.unshared"
  | "wishlist.wishlist.archived"
  | "wishlist.item.added"
  | "wishlist.item.removed"
  | "wishlist.item.moved_to_cart";

export interface WishlistTransitionedData {
  readonly wishlistId: string;
  readonly customerRef: string;
  readonly event: WishlistEventName;
  readonly status: WishlistStatusValue;
  readonly itemCount: number;
  /** The product ref of an item-scoped fact (added/removed/moved), when applicable. */
  readonly productRef?: string;
}

/**
 * Raised on every validated wishlist fact (lifecycle or item change). The translator maps it to the canonical
 * `event` type it carries. Wishlist publishes wishlist/item facts only — it never owns product data and never
 * modifies the cart directly (move-to-cart emits an event; Cart addition is a referenced port call).
 */
export class WishlistTransitioned extends DomainEvent {
  readonly eventName = "wishlist.wishlist.transitioned";
  readonly data: WishlistTransitionedData;

  constructor(props: DomainEventProps, data: WishlistTransitionedData) {
    super(props);
    this.data = data;
  }
}
