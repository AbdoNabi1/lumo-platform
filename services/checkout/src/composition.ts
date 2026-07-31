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
import { CheckoutController } from "./interfaces/checkout.controller";

export interface CheckoutWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredCheckout {
  readonly checkout: CheckoutController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/**
 * Composition root for the Checkout context — wires the slice with in-memory adapters, including
 * offline stubs for the 5 orchestration ports (production swaps these for the Pricing/Inventory/
 * Finance/Shipping/Promotions adapters, or the ADR-0012 saga's own activities).
 */
export function wireCheckout(deps: CheckoutWiringDeps): WiredCheckout {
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

  const pricingValidation = new InMemoryPricingValidationAdapter();
  const inventoryValidation = new InMemoryInventoryValidationAdapter();
  const taxCalculation = new InMemoryTaxCalculationAdapter();
  const shippingCalculation = new InMemoryShippingCalculationAdapter();
  const promotionValidation = new InMemoryPromotionValidationAdapter();

  const controller = new CheckoutController({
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
    selectShipping: new SelectShipping({ sessions, unitOfWork }),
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
