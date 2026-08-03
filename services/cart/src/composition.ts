import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import {
  PrismaOutboxStore,
  PrismaUnitOfWork,
  type Database,
  type TransactionClient,
} from "@platform/db";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type EventContext,
  type Subscriber,
} from "@platform/messaging";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { AbandonCart } from "./application/abandon-cart.use-case";
import { AddItem } from "./application/add-item.use-case";
import {
  ClearCart,
  ExpireCart,
  LockCart,
  RestoreCart,
  SaveCartForLater,
  UnlockCart,
} from "./application/cart-lifecycle.use-cases";
import { ChangeItemQuantity } from "./application/change-item-quantity.use-case";
import { CheckOutCart } from "./application/check-out-cart.use-case";
import { CreateCart } from "./application/create-cart.use-case";
import { MergeGuestCart } from "./application/merge-cart.use-case";
import { RemoveItem } from "./application/remove-item.use-case";
import { ReplaceVariant } from "./application/replace-variant.use-case";
import type { CartRepository } from "./domain/cart-repository";
import { CartEventTranslator } from "./infrastructure/cart-event-translator";
import { InMemoryCartRepository } from "./infrastructure/in-memory-cart-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaCartRepository } from "./infrastructure/prisma-cart-repository";
import { CartController } from "./interfaces/cart.controller";

export interface CartWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Integration Sprint — this context had NO prisma branch at all until now). */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredCart {
  readonly cart: CartController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(
  carts: CartRepository,
  unitOfWork: TransactionalUnitOfWork<unknown>,
  deps: CartWiringDeps,
): CartController {
  const lifecycle = { carts, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new CartController({
    createCart: new CreateCart({ carts, unitOfWork, idGenerator: deps.idGenerator }),
    addItem: new AddItem({ carts, unitOfWork, idGenerator: deps.idGenerator }),
    removeItem: new RemoveItem({ carts, unitOfWork }),
    changeItemQuantity: new ChangeItemQuantity({ carts, unitOfWork }),
    replaceVariant: new ReplaceVariant({ carts, unitOfWork, idGenerator: deps.idGenerator }),
    clearCart: new ClearCart(lifecycle),
    mergeGuestCart: new MergeGuestCart(lifecycle),
    lockCart: new LockCart(lifecycle),
    unlockCart: new UnlockCart(lifecycle),
    saveCart: new SaveCartForLater(lifecycle),
    restoreCart: new RestoreCart(lifecycle),
    expireCart: new ExpireCart(lifecycle),
    checkOutCart: new CheckOutCart({
      carts,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    abandonCart: new AbandonCart({
      carts,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
  });
}

const PUBLISHED_EVENT_TYPES = [
  "cart.cart.checked_out.v1",
  "cart.cart.abandoned.v1",
  "cart.cart.merged.v1",
  "cart.cart.locked.v1",
  "cart.cart.saved.v1",
  "cart.cart.expired.v1",
] as const;

/** Composition root for the Cart context. Prisma slice when `prisma` is present; else in-memory. */
export function wireCart(deps: CartWiringDeps): WiredCart {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) {
      throw new Error("wireCart: tenantId is required when prisma is provided (ADR-0008).");
    }
    const outbox = new OutboxWriter<TransactionClient>({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new CartEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "cart",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const carts = new PrismaCartRepository({ prisma: deps.prisma, outbox, context, tenantId });
    const controller = buildController(carts, new PrismaUnitOfWork(deps.prisma), deps);
    return { cart: controller, drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new CartEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "cart",
  });
  const context: EventContext = rootEventContext(deps.idGenerator);

  const carts = new InMemoryCartRepository({ outbox: outboxWriter, context });
  const controller = buildController(carts, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of PUBLISHED_EVENT_TYPES) {
    bus.subscribe(type, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    cart: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
