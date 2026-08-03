import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { WishlistTransitioned } from "../domain/events/wishlist-transitioned.event";

/** Maps Wishlist domain events to integration events. */
export class WishlistEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof WishlistTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: "wishlist", payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Wishlist publishes (runtime-verified by `wishlistModule`). Every type is
 * `<context>.<aggregate>.<event>`. Wishlist publishes wishlist/item facts only — it owns no product data and
 * never modifies the cart directly (move-to-cart is a port call + this event).
 */
export const WISHLIST_PUBLISHED_EVENTS = [
  "wishlist.wishlist.created",
  "wishlist.wishlist.shared",
  "wishlist.wishlist.unshared",
  "wishlist.wishlist.archived",
  "wishlist.item.added",
  "wishlist.item.removed",
  "wishlist.item.moved_to_cart",
] as const;
