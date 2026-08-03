import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type Subscriber,
} from "@platform/messaging";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { AddItem, ArchiveWishlist, CreateWishlist, MoveToCart, RemoveItem, ShareWishlist, type WishlistDeps } from "./application/wishlist.use-cases";
import type { WishlistRepository } from "./domain/wishlist-repository";
import { InMemoryCartPort } from "./infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { InMemoryWishlistRepository } from "./infrastructure/in-memory-wishlist-repository";
import { PrismaWishlistRepository } from "./infrastructure/prisma-wishlist-repository";
import { WishlistEventTranslator, WISHLIST_PUBLISHED_EVENTS } from "./infrastructure/wishlist-event-translator";
import { WishlistController } from "./interfaces/wishlist.controller";

export interface WishlistWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredWishlist {
  readonly wishlist: WishlistController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(wishlists: WishlistRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: WishlistWiringDeps): WishlistController {
  const base: WishlistDeps = { wishlists, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new WishlistController({
    createWishlist: new CreateWishlist(base),
    addItem: new AddItem(base),
    removeItem: new RemoveItem(base),
    moveToCart: new MoveToCart({ ...base, cart: new InMemoryCartPort() }),
    shareWishlist: new ShareWishlist(base),
    archiveWishlist: new ArchiveWishlist(base),
  });
}

/** Composition root for the Wishlist context. Prisma slice when `prisma` is present; else in-memory. */
export function wireWishlist(deps: WishlistWiringDeps): WiredWishlist {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireWishlist: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new WishlistEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "wishlist" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const wishlists = new PrismaWishlistRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { wishlist: buildController(wishlists, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new WishlistEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "wishlist" });
  const context = rootEventContext(deps.idGenerator);
  const wishlists = new InMemoryWishlistRepository({ outbox: outboxWriter, context });
  const controller = buildController(wishlists, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of WISHLIST_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { wishlist: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}
