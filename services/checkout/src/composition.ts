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
import {
  SelectPayment,
  SelectShipping,
  SetBillingAddress,
  SetShippingAddress,
} from "./application/checkout-details.use-cases";
import {
  ExpireCheckout,
  GenerateOrderDraft,
  GeneratePaymentIntentRequest,
  LockCheckout,
} from "./application/checkout-handoff.use-cases";
import {
  RecalculateTotals,
  RequestShippingQuote,
  RequestTaxCalculation,
  ValidateCheckout,
  ValidatePromotion,
} from "./application/checkout-orchestration.use-cases";
import { CompleteCheckout } from "./application/complete-checkout.use-case";
import { FailCheckout } from "./application/fail-checkout.use-case";
import { StartCheckout } from "./application/start-checkout.use-case";
import { CheckoutEventTranslator } from "./infrastructure/checkout-event-translator";
import type { CheckoutSessionRepository } from "./domain/checkout-session-repository";
import { InMemoryCheckoutSessionRepository } from "./infrastructure/in-memory-checkout-session-repository";
import {
  InMemoryInventoryValidation,
  InMemoryPricingValidation,
  InMemoryPromotionValidation,
  InMemoryShippingCalculation,
  InMemoryTaxCalculation,
} from "./infrastructure/in-memory-orchestration-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaCheckoutSessionRepository } from "./infrastructure/prisma-checkout-session-repository";
import { CheckoutController } from "./interfaces/checkout.controller";
import type {
  InventoryValidationPort,
  PricingValidationPort,
  PromotionValidationPort,
  ShippingCalculationPort,
  TaxCalculationPort,
} from "./application/ports";

export interface CheckoutWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Integration Sprint — this context had NO prisma branch at all until now). */
  readonly prisma?: Database;
  readonly tenantId?: string;
  /**
   * Real cross-context orchestration ports (Integration Sprint, Phase 1). Each is omitted ⇒ the
   * deterministic in-memory stub in `infrastructure/in-memory-orchestration-adapters.ts` (local
   * dev / tests only). `no-cross-service-internals` (`.dependency-cruiser.cjs`) forbids Checkout
   * from importing Pricing/Inventory/Finance/Shipping/Promotions directly, so the real adapters are
   * composed at the app layer (`apps/admin`/`apps/runtime`) and injected here — never inside this
   * file. A `prisma`-configured production composition MUST supply all five explicitly; silently
   * falling back here would reintroduce the exact bug this sprint exists to close.
   */
  readonly pricing?: PricingValidationPort;
  readonly inventory?: InventoryValidationPort;
  readonly tax?: TaxCalculationPort;
  readonly shipping?: ShippingCalculationPort;
  readonly promotion?: PromotionValidationPort;
}

export interface WiredCheckout {
  readonly checkout: CheckoutController;
  /**
   * The typed, machine-consumable command surface for a cross-context orchestrator (the purchase
   * saga) — see `WiredPromotions.queries`'s doc comment (`@platform/promotions`) for why this is
   * separate from `checkout`.
   */
  readonly activities: {
    readonly validateCheckout: ValidateCheckout;
    readonly generateOrderDraft: GenerateOrderDraft;
    readonly generatePaymentIntentRequest: GeneratePaymentIntentRequest;
    readonly completeCheckout: CompleteCheckout;
    readonly failCheckout: FailCheckout;
  };
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Builds the controller + the saga-facing activities surface from a persistence slice. */
function buildController(
  sessions: CheckoutSessionRepository,
  unitOfWork: TransactionalUnitOfWork<unknown>,
  deps: CheckoutWiringDeps,
): { controller: CheckoutController; activities: WiredCheckout["activities"] } {
  const base = { sessions, unitOfWork };
  const withClock = { ...base, idGenerator: deps.idGenerator, clock: deps.clock };

  // Real adapters when supplied by the app-layer composition root; in-memory stubs otherwise
  // (local dev / tests — see the `CheckoutWiringDeps` doc comment above).
  const pricing = deps.pricing ?? new InMemoryPricingValidation();
  const inventory = deps.inventory ?? new InMemoryInventoryValidation();
  const tax = deps.tax ?? new InMemoryTaxCalculation();
  const shipping = deps.shipping ?? new InMemoryShippingCalculation();
  const promotion = deps.promotion ?? new InMemoryPromotionValidation();

  const validateCheckout = new ValidateCheckout({ sessions, pricing, inventory });
  const generateOrderDraft = new GenerateOrderDraft({ sessions });
  const generatePaymentIntentRequest = new GeneratePaymentIntentRequest({ sessions });
  const completeCheckout = new CompleteCheckout({ ...withClock });
  const failCheckout = new FailCheckout({ ...withClock });

  const controller = new CheckoutController({
    startCheckout: new StartCheckout({ sessions, unitOfWork, idGenerator: deps.idGenerator }),
    setBillingAddress: new SetBillingAddress(base),
    setShippingAddress: new SetShippingAddress(base),
    selectShipping: new SelectShipping(base),
    selectPayment: new SelectPayment(base),
    requestTaxCalculation: new RequestTaxCalculation({ ...withClock, tax }),
    requestShippingQuote: new RequestShippingQuote({ sessions, shipping }),
    validateCheckout,
    validatePromotion: new ValidatePromotion({ ...base, promotion }),
    recalculateTotals: new RecalculateTotals(withClock),
    lockCheckout: new LockCheckout(withClock),
    expireCheckout: new ExpireCheckout(withClock),
    generateOrderDraft,
    generatePaymentIntentRequest,
    completeCheckout,
    failCheckout,
  });

  return {
    controller,
    activities: {
      validateCheckout,
      generateOrderDraft,
      generatePaymentIntentRequest,
      completeCheckout,
      failCheckout,
    },
  };
}

const PUBLISHED_EVENT_TYPES = [
  "checkout.checkout_session.completed.v1",
  "checkout.checkout_session.failed.v1",
  "checkout.checkout_session.recalculated.v1",
  "checkout.checkout_session.locked.v1",
  "checkout.checkout_session.expired.v1",
] as const;

/** Composition root for the Checkout context. Prisma slice when `prisma` is present; else in-memory. */
export function wireCheckout(deps: CheckoutWiringDeps): WiredCheckout {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) {
      throw new Error("wireCheckout: tenantId is required when prisma is provided (ADR-0008).");
    }
    const outbox = new OutboxWriter<TransactionClient>({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new CheckoutEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "checkout",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const sessions = new PrismaCheckoutSessionRepository({
      prisma: deps.prisma,
      outbox,
      context,
      tenantId,
    });
    const { controller, activities } = buildController(
      sessions,
      new PrismaUnitOfWork(deps.prisma),
      deps,
    );
    return {
      checkout: controller,
      activities,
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
  const context: EventContext = rootEventContext(deps.idGenerator);

  const sessions = new InMemoryCheckoutSessionRepository({ outbox: outboxWriter, context });
  const { controller, activities } = buildController(sessions, new InMemoryUnitOfWork(), deps);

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
    checkout: controller,
    activities,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
