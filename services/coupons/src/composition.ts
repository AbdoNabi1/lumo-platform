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
import { AdvanceCoupon, CreateCoupon, RedeemCoupon } from "./application/coupon.use-cases";
import type { PromotionsPort } from "./application/ports";
import {
  CouponsEventTranslator,
  COUPONS_PUBLISHED_EVENTS,
} from "./infrastructure/coupons-event-translator";
import { InMemoryCouponRepository } from "./infrastructure/in-memory-coupon-repository";
import { InMemoryPromotionsPort } from "./infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { CouponsController } from "./interfaces/coupons.controller";

export interface CouponsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Defaults to the in-memory stub (always-active) until a real cross-context adapter is wired (deferred, G-39). */
  readonly promotions?: PromotionsPort;
}

export interface WiredCoupons {
  readonly coupons: CouponsController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Coupons context — wires the slice with in-memory adapters. */
export function wireCoupons(deps: CouponsWiringDeps): WiredCoupons {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new CouponsEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "coupons",
  });
  const context = rootEventContext(deps.idGenerator);

  const coupons = new InMemoryCouponRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const promotions = deps.promotions ?? new InMemoryPromotionsPort();

  const couponDeps = { coupons, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };

  const controller = new CouponsController({
    createCoupon: new CreateCoupon(couponDeps),
    advanceCoupon: new AdvanceCoupon(couponDeps),
    redeemCoupon: new RedeemCoupon({ ...couponDeps, promotions }),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of COUPONS_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    coupons: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
