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
import { ActivatePriceList } from "./application/activate-price-list.use-case";
import { ChangePrice } from "./application/change-price.use-case";
import { CreatePrice } from "./application/create-price.use-case";
import { CreatePriceList } from "./application/create-price-list.use-case";
import { CreatePricingRule } from "./application/create-pricing-rule.use-case";
import { CreateTaxClass } from "./application/create-tax-class.use-case";
import { ListPrices } from "./application/list-prices.use-case";
import { PublishPrice } from "./application/publish-price.use-case";
import { InMemoryPriceListRepository } from "./infrastructure/in-memory-price-list-repository";
import { InMemoryPriceRepository } from "./infrastructure/in-memory-price-repository";
import {
  InMemoryPricingRuleRepository,
  InMemoryTaxClassRepository,
} from "./infrastructure/in-memory-pricing-registry-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PricingEventTranslator } from "./infrastructure/pricing-event-translator";
import { PriceListController } from "./interfaces/price-list.controller";
import { PriceController } from "./interfaces/price.controller";
import { RegistryController } from "./interfaces/registry.controller";

export interface PricingWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredPricing {
  readonly prices: PriceController;
  readonly priceLists: PriceListController;
  readonly registry: RegistryController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Pricing context — wires the slice with in-memory adapters. */
export function wirePricing(deps: PricingWiringDeps): WiredPricing {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new PricingEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "pricing",
  });
  const context = rootEventContext(deps.idGenerator);

  const prices = new InMemoryPriceRepository({ outbox: outboxWriter, context });
  const priceLists = new InMemoryPriceListRepository({ outbox: outboxWriter, context });
  const taxClasses = new InMemoryTaxClassRepository({ outbox: outboxWriter, context });
  const pricingRules = new InMemoryPricingRuleRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();

  const priceController = new PriceController({
    createPrice: new CreatePrice({ prices, unitOfWork, idGenerator: deps.idGenerator }),
    changePrice: new ChangePrice({
      prices,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    publishPrice: new PublishPrice({
      prices,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    listPrices: new ListPrices({ prices }),
  });
  const priceListController = new PriceListController({
    createPriceList: new CreatePriceList({ priceLists, unitOfWork, idGenerator: deps.idGenerator }),
    activatePriceList: new ActivatePriceList({ priceLists, unitOfWork }),
  });
  const registryController = new RegistryController({
    createTaxClass: new CreateTaxClass({
      taxClasses,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    createPricingRule: new CreatePricingRule({
      pricingRules,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  bus.subscribe("pricing.price.changed.v1", sink);
  bus.subscribe("pricing.price.published.v1", sink);
  bus.subscribe("pricing.tax_class.created.v1", sink);
  bus.subscribe("pricing.pricing_rule.created.v1", sink);

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    prices: priceController,
    priceLists: priceListController,
    registry: registryController,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
