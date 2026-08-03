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
  type EventContext,
  type Subscriber,
} from "@platform/messaging";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { ActivatePriceList } from "./application/activate-price-list.use-case";
import { ChangePrice } from "./application/change-price.use-case";
import { CreatePrice } from "./application/create-price.use-case";
import { CreatePriceList } from "./application/create-price-list.use-case";
import { CreatePricingRule } from "./application/create-pricing-rule.use-case";
import { CreateTaxClass } from "./application/create-tax-class.use-case";
import { ListPrices } from "./application/list-prices.use-case";
import { PublishPrice } from "./application/publish-price.use-case";
import { ValidatePriceLines } from "./application/validate-price-lines.use-case";
import type { PriceRepository } from "./domain/price-repository";
import type { PriceListRepository } from "./domain/price-list-repository";
import type { PricingRuleRepository } from "./domain/pricing-rule-repository";
import type { TaxClassRepository } from "./domain/tax-class-repository";
import { InMemoryPriceListRepository } from "./infrastructure/in-memory-price-list-repository";
import { InMemoryPriceRepository } from "./infrastructure/in-memory-price-repository";
import {
  InMemoryPricingRuleRepository,
  InMemoryTaxClassRepository,
} from "./infrastructure/in-memory-pricing-registry-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PricingEventTranslator } from "./infrastructure/pricing-event-translator";
import {
  PrismaPricingRuleRepository,
  PrismaTaxClassRepository,
} from "./infrastructure/prisma-pricing-registry-repositories";
import {
  PrismaPriceListRepository,
  PrismaPriceRepository,
} from "./infrastructure/prisma-pricing-repositories";
import { PriceListController } from "./interfaces/price-list.controller";
import { PriceController } from "./interfaces/price.controller";
import { RegistryController } from "./interfaces/registry.controller";

export interface PricingWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6B / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredPricing {
  readonly prices: PriceController;
  readonly priceLists: PriceListController;
  /** Tax-class classifications + pricing rules (Sprint 4.4). */
  readonly registry: RegistryController;
  /**
   * The typed, machine-consumable read surface for OTHER contexts (e.g. Checkout) — see
   * `WiredPromotions.queries`'s doc comment for why this is separate from `prices`.
   */
  readonly queries: { readonly validatePriceLines: ValidatePriceLines };
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

interface Repos {
  readonly prices: PriceRepository;
  readonly priceLists: PriceListRepository;
  readonly taxClasses: TaxClassRepository;
  readonly rules: PricingRuleRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
}

interface Controllers {
  readonly prices: PriceController;
  readonly priceLists: PriceListController;
  readonly registry: RegistryController;
}

/** Builds the interface controllers from a persistence slice — shared by the Prisma + in-memory paths. */
function buildControllers(repos: Repos, idGenerator: IdGenerator, clock: Clock): Controllers {
  const { prices, priceLists, taxClasses, rules, unitOfWork } = repos;
  return {
    prices: new PriceController({
      createPrice: new CreatePrice({ prices, unitOfWork, idGenerator }),
      changePrice: new ChangePrice({ prices, unitOfWork, idGenerator, clock }),
      publishPrice: new PublishPrice({ prices, unitOfWork, idGenerator, clock }),
      listPrices: new ListPrices({ prices }),
    }),
    priceLists: new PriceListController({
      createPriceList: new CreatePriceList({ priceLists, unitOfWork, idGenerator }),
      activatePriceList: new ActivatePriceList({ priceLists, unitOfWork }),
    }),
    registry: new RegistryController({
      createTaxClass: new CreateTaxClass({ taxClasses, unitOfWork, idGenerator, clock }),
      createPricingRule: new CreatePricingRule({ rules, unitOfWork, idGenerator, clock }),
    }),
  };
}

/** Composition root for the Pricing context. Prisma slice when `prisma` is present; else in-memory. */
export function wirePricing(deps: PricingWiringDeps): WiredPricing {
  // Production path (Phase 6B / G-39): Prisma repositories + unit of work + tx-scoped outbox.
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) {
      throw new Error("wirePricing: tenantId is required when prisma is provided (ADR-0008).");
    }
    const outbox = new OutboxWriter({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new PricingEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "pricing",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const repoDeps = { prisma: deps.prisma, outbox, context, tenantId };
    const repos: Repos = {
      prices: new PrismaPriceRepository(repoDeps),
      priceLists: new PrismaPriceListRepository(repoDeps),
      taxClasses: new PrismaTaxClassRepository(repoDeps),
      rules: new PrismaPricingRuleRepository(repoDeps),
      unitOfWork: new PrismaUnitOfWork(deps.prisma),
    };
    const controllers = buildControllers(repos, deps.idGenerator, deps.clock);
    return {
      prices: controllers.prices,
      priceLists: controllers.priceLists,
      registry: controllers.registry,
      queries: {
        validatePriceLines: new ValidatePriceLines({ prices: repos.prices, clock: deps.clock }),
      },
      drainOutbox: async () => 0,
      deliveredEventTypes: [],
    };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new PricingEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "pricing",
  });
  const context: EventContext = rootEventContext(deps.idGenerator);
  const registryDeps = { outbox: outboxWriter, context };

  const repos: Repos = {
    prices: new InMemoryPriceRepository({ outbox: outboxWriter, context }),
    priceLists: new InMemoryPriceListRepository({ outbox: outboxWriter, context }),
    taxClasses: new InMemoryTaxClassRepository(registryDeps),
    rules: new InMemoryPricingRuleRepository(registryDeps),
    unitOfWork: new InMemoryUnitOfWork(),
  };
  const controllers = buildControllers(repos, deps.idGenerator, deps.clock);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of [
    "pricing.price.changed.v1",
    "pricing.price.published.v1",
    "pricing.tax_class.created.v1",
    "pricing.pricing_rule.created.v1",
  ]) {
    bus.subscribe(type, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    prices: controllers.prices,
    priceLists: controllers.priceLists,
    registry: controllers.registry,
    queries: {
      validatePriceLines: new ValidatePriceLines({ prices: repos.prices, clock: deps.clock }),
    },
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
