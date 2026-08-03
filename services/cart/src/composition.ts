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
import { CartEventTranslator } from "./infrastructure/cart-event-translator";
import { InMemoryCartRepository } from "./infrastructure/in-memory-cart-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { CartController } from "./interfaces/cart.controller";

export interface CartWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredCart {
  readonly cart: CartController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Cart context — wires the slice with in-memory adapters. */
export function wireCart(deps: CartWiringDeps): WiredCart {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new CartEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "cart",
  });
  const context = rootEventContext(deps.idGenerator);

  const carts = new InMemoryCartRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();

  const controller = new CartController({
    createCart: new CreateCart({ carts, unitOfWork, idGenerator: deps.idGenerator }),
    addItem: new AddItem({ carts, unitOfWork, idGenerator: deps.idGenerator }),
    removeItem: new RemoveItem({ carts, unitOfWork }),
    changeItemQuantity: new ChangeItemQuantity({ carts, unitOfWork }),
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
    replaceVariant: new ReplaceVariant({ carts, unitOfWork, idGenerator: deps.idGenerator }),
    mergeGuestCart: new MergeGuestCart({
      carts,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    lockCart: new LockCart({ carts, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock }),
    unlockCart: new UnlockCart({ carts, unitOfWork }),
    saveCartForLater: new SaveCartForLater({
      carts,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    restoreCart: new RestoreCart({ carts, unitOfWork }),
    expireCart: new ExpireCart({
      carts,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    clearCart: new ClearCart({ carts, unitOfWork }),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  bus.subscribe("cart.cart.checked_out.v1", sink);
  bus.subscribe("cart.cart.abandoned.v1", sink);
  bus.subscribe("cart.cart.merged.v1", sink);
  bus.subscribe("cart.cart.locked.v1", sink);
  bus.subscribe("cart.cart.saved.v1", sink);
  bus.subscribe("cart.cart.expired.v1", sink);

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
