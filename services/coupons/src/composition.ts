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
import {
  AdvanceCoupon,
  IssueCoupon,
  LookupCouponByCode,
  RedeemCoupon,
  type CouponDeps,
} from "./application/coupon.use-cases";
import type { CouponRepository } from "./domain/coupon-repository";
import {
  CouponsEventTranslator,
  COUPONS_PUBLISHED_EVENTS,
} from "./infrastructure/coupons-event-translator";
import { InMemoryCouponRepository } from "./infrastructure/in-memory-coupon-repository";
import { InMemoryPromotionsPort } from "./infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaCouponRepository } from "./infrastructure/prisma-coupon-repository";
import { CouponsController } from "./interfaces/coupons.controller";
import type { PromotionsPort } from "./application/ports";

export interface CouponsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
  /**
   * Real cross-context adapter for {@link PromotionsPort} (Integration Sprint, Phase 1). Composed
   * at the app layer only (`no-cross-service-internals` forbids Coupons from importing Promotions
   * directly) and injected here. Omitted ⇒ `InMemoryPromotionsPort` (local dev / tests only — never
   * silently used in a `prisma`-configured production composition without the caller supplying this).
   */
  readonly promotions?: PromotionsPort;
}

export interface WiredCoupons {
  readonly coupons: CouponsController;
  /**
   * The typed, machine-consumable read surface for OTHER contexts (e.g. Checkout) — see
   * `WiredPromotions.queries`'s doc comment for why this is separate from `coupons`.
   */
  readonly queries: { readonly lookupCouponByCode: LookupCouponByCode };
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(
  coupons: CouponRepository,
  unitOfWork: TransactionalUnitOfWork<unknown>,
  deps: CouponsWiringDeps,
): CouponsController {
  const base: CouponDeps = {
    coupons,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };
  const promotions = deps.promotions ?? new InMemoryPromotionsPort();
  return new CouponsController({
    issueCoupon: new IssueCoupon(base),
    redeemCoupon: new RedeemCoupon({ ...base, promotions }),
    advanceCoupon: new AdvanceCoupon(base),
  });
}

/** Composition root for the Coupons context. Prisma slice when `prisma` is present; else in-memory. */
export function wireCoupons(deps: CouponsWiringDeps): WiredCoupons {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined)
      throw new Error("wireCoupons: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new CouponsEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "coupons",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const coupons = new PrismaCouponRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return {
      coupons: buildController(coupons, new PrismaUnitOfWork(deps.prisma), deps),
      queries: { lookupCouponByCode: new LookupCouponByCode({ coupons, clock: deps.clock }) },
      drainOutbox: async () => 0,
      deliveredEventTypes: [],
    };
  }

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
  const controller = buildController(coupons, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of COUPONS_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    coupons: controller,
    queries: { lookupCouponByCode: new LookupCouponByCode({ coupons, clock: deps.clock }) },
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
