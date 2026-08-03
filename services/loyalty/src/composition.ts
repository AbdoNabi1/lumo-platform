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
import { AdvanceAccount, EarnPoints, OpenAccount, RedeemReward, SpendPoints, type LoyaltyDeps } from "./application/loyalty.use-cases";
import type { LoyaltyAccountRepository } from "./domain/loyalty-account-repository";
import { InMemoryLoyaltyAccountRepository } from "./infrastructure/in-memory-loyalty-account-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { LoyaltyEventTranslator, LOYALTY_PUBLISHED_EVENTS } from "./infrastructure/loyalty-event-translator";
import { PrismaLoyaltyAccountRepository } from "./infrastructure/prisma-loyalty-account-repository";
import { LoyaltyController } from "./interfaces/loyalty.controller";

export interface LoyaltyWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredLoyalty {
  readonly loyalty: LoyaltyController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(accounts: LoyaltyAccountRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: LoyaltyWiringDeps): LoyaltyController {
  const base: LoyaltyDeps = { accounts, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new LoyaltyController({
    openAccount: new OpenAccount(base),
    earnPoints: new EarnPoints(base),
    spendPoints: new SpendPoints(base),
    redeemReward: new RedeemReward(base),
    advanceAccount: new AdvanceAccount(base),
  });
}

/** Composition root for the Loyalty context. Prisma slice when `prisma` is present; else in-memory. */
export function wireLoyalty(deps: LoyaltyWiringDeps): WiredLoyalty {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireLoyalty: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new LoyaltyEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "loyalty" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const accounts = new PrismaLoyaltyAccountRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { loyalty: buildController(accounts, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new LoyaltyEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "loyalty" });
  const context = rootEventContext(deps.idGenerator);
  const accounts = new InMemoryLoyaltyAccountRepository({ outbox: outboxWriter, context });
  const controller = buildController(accounts, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of LOYALTY_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { loyalty: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}
