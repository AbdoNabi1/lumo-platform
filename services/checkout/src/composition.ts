import type { Clock, IdGenerator } from "@platform/contracts";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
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
import type { TransactionalUnitOfWork } from "@platform/repository";
import {
  LoadItems,
  SelectPayment,
  SelectShipping,
  SetBillingAddress,
  SetShippingAddress,
} from "./application/checkout-details.use-cases";
import {
  GenerateOrderDraft,
  GeneratePaymentIntentRequest,
} from "./application/checkout-handoff.use-cases";
import {
  ExpireCheckout,
  Lock,
  RecalculateTotals,
  RequestShippingQuote,
  RequestTaxCalculation,
  ValidateCheckout,
  ValidatePromotion,
} from "./application/checkout-orchestration.use-cases";
import { CompleteCheckout } from "./application/complete-checkout.use-case";
import { FailCheckout } from "./application/fail-checkout.use-case";
import { StartCheckout } from "./application/start-checkout.use-case";
import type { CheckoutSessionRepository } from "./domain/checkout-session-repository";
import { CheckoutEventTranslator } from "./infrastructure/checkout-event-translator";
import { InMemoryCheckoutSessionRepository } from "./infrastructure/in-memory-checkout-session-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  InMemoryInventoryValidationAdapter,
  InMemoryPricingValidationAdapter,
  InMemoryPromotionValidationAdapter,
  InMemoryShippingCalculationAdapter,
  InMemoryTaxCalculationAdapter,
} from "./infrastructure/in-memory-orchestration-adapters";
import { PrismaCheckoutSessionRepository } from "./infrastructure/prisma-checkout-session-repository";
import { CheckoutController } from "./interfaces/checkout.controller";

export interface CheckoutWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /**
   * Production persistence (G-39/C-01). Present ⇒ `PrismaCheckoutSessionRepository` +
   * `PrismaUnitOfWork` (same `prisma?`/`tenantId?`-presence convention as `wireOrders`/`wireCart`);
   * absent ⇒ in-memory, unchanged. The 5 orchestration ports stay in-memory in both branches —
   * reference-only stubs, not persistence, out of scope for C-01.
   */
  readonly prisma?: Database;
  /** Required alongside `prisma` (ADR-0008) — every Checkout table is tenant-scoped. */
  readonly tenantId?: string;
}

export interface WiredCheckout {
  readonly checkout: CheckoutController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Builds the `CheckoutController` from an already-wired repo + unit of work — shared by both branches so the use-case wiring is written exactly once. */
function buildController(
  sessions: CheckoutSessionRepository,
  unitOfWork: TransactionalUnitOfWork<unknown>,
  deps: CheckoutWiringDeps,
): CheckoutController {
  const pricingValidation = new InMemoryPricingValidationAdapter();
  const inventoryValidation = new InMemoryInventoryValidationAdapter();
  const taxCalculation = new InMemoryTaxCalculationAdapter();
  const shippingCalculation = new InMemoryShippingCalculationAdapter();
  const promotionValidation = new InMemoryPromotionValidationAdapter();

  return new CheckoutController({
    startCheckout: new StartCheckout({ sessions, unitOfWork, idGenerator: deps.idGenerator }),
    completeCheckout: new CompleteCheckout({
      sessions,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    failCheckout: new FailCheckout({
      sessions,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    loadItems: new LoadItems({ sessions, unitOfWork }),
    setBillingAddress: new SetBillingAddress({ sessions, unitOfWork }),
    setShippingAddress: new SetShippingAddress({ sessions, unitOfWork }),
    selectShipping: new SelectShipping({ sessions, unitOfWork, shippingCalculation }),
    selectPayment: new SelectPayment({ sessions, unitOfWork }),
    validateCheckout: new ValidateCheckout({ sessions, pricingValidation, inventoryValidation }),
    requestTaxCalculation: new RequestTaxCalculation({
      sessions,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
      taxCalculation,
    }),
    requestShippingQuote: new RequestShippingQuote({ sessions, shippingCalculation }),
    validatePromotion: new ValidatePromotion({
      sessions,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
      promotionValidation,
    }),
    recalculateTotals: new RecalculateTotals({
      sessions,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    lock: new Lock({ sessions, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock }),
    expireCheckout: new ExpireCheckout({
      sessions,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    generateOrderDraft: new GenerateOrderDraft({ sessions }),
    generatePaymentIntentRequest: new GeneratePaymentIntentRequest({ sessions }),
  });
}

/**
 * Composition root for the Checkout context. Prisma slice (`PrismaCheckoutSessionRepository` +
 * `PrismaUnitOfWork`) when `prisma` is present; else in-memory, including offline stubs for the 5
 * orchestration ports (production swaps these for the Pricing/Inventory/Finance/Shipping/
 * Promotions adapters, or the ADR-0012 saga's own activities — untouched by this change).
 */
export function wireCheckout(deps: CheckoutWiringDeps): WiredCheckout {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) {
      throw new Error("wireCheckout: tenantId is required when prisma is provided (ADR-0008).");
    }
    const outbox = new OutboxWriter({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new CheckoutEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "checkout",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const sessions = new PrismaCheckoutSessionRepository({
      prisma: deps.prisma,
      tenantId,
      outbox,
      context,
    });
    const unitOfWork = new PrismaUnitOfWork(deps.prisma);

    return {
      checkout: buildController(sessions, unitOfWork, deps),
      drainOutbox: async () => 0,
      deliveredEventTypes: [],
    };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new CheckoutEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "checkout",
  });
  const context = rootEventContext(deps.idGenerator);

  const sessions = new InMemoryCheckoutSessionRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const controller = buildController(sessions, unitOfWork, deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  bus.subscribe("checkout.checkout_session.completed.v1", sink);
  bus.subscribe("checkout.checkout_session.failed.v1", sink);
  bus.subscribe("checkout.checkout_session.recalculated.v1", sink);
  bus.subscribe("checkout.checkout_session.locked.v1", sink);
  bus.subscribe("checkout.checkout_session.expired.v1", sink);

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    checkout: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
