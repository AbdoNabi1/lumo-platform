import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type Subscriber,
} from "@platform/messaging";
import {
  AddWishlistItem,
  AdvanceWishlist,
  CreateWishlist,
  MoveWishlistItemToCart,
  RemoveWishlistItem,
  ShareWishlistItem,
} from "./application/wishlist.use-cases";
import type { CartPort } from "./application/ports";
import { InMemoryCartPort } from "./infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { InMemoryWishlistRepository } from "./infrastructure/in-memory-wishlist-repository";
import {
  WISHLIST_PUBLISHED_EVENTS,
  WishlistEventTranslator,
} from "./infrastructure/wishlist-event-translator";
import { WishlistController } from "./interfaces/wishlist.controller";

export interface WishlistWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Defaults to the in-memory stub until a real cross-context adapter is wired (deferred, G-39). */
  readonly cart?: CartPort;
}

export interface WiredWishlist {
  readonly wishlist: WishlistController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Wishlist context — wires the slice with in-memory adapters. */
export function wireWishlist(deps: WishlistWiringDeps): WiredWishlist {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new WishlistEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "wishlist",
  });
  const context = rootEventContext(deps.idGenerator);

  const wishlists = new InMemoryWishlistRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const cart = deps.cart ?? new InMemoryCartPort();

  const wishlistDeps = { wishlists, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };

  const controller = new WishlistController({
    createWishlist: new CreateWishlist(wishlistDeps),
    advanceWishlist: new AdvanceWishlist(wishlistDeps),
    addWishlistItem: new AddWishlistItem(wishlistDeps),
    removeWishlistItem: new RemoveWishlistItem(wishlistDeps),
    shareWishlistItem: new ShareWishlistItem(wishlistDeps),
    moveWishlistItemToCart: new MoveWishlistItemToCart({ ...wishlistDeps, cart }),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of WISHLIST_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    wishlist: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
