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
  AdvanceAccount,
  CompleteReferral,
  EarnPoints,
  OpenAccount,
  RecordCashback,
  RedeemReward,
  SpendPoints,
} from "./application/loyalty.use-cases";
import { InMemoryLoyaltyAccountRepository } from "./infrastructure/in-memory-loyalty-account-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  LOYALTY_PUBLISHED_EVENTS,
  LoyaltyEventTranslator,
} from "./infrastructure/loyalty-event-translator";
import { LoyaltyController } from "./interfaces/loyalty.controller";
import { RewardTier } from "./domain/value-objects/reward-tier";

export interface LoyaltyWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** The reward-tier ladder; defaults to a standard bronze/silver/gold ladder. */
  readonly tiers?: readonly RewardTier[];
}

export interface WiredLoyalty {
  readonly loyalty: LoyaltyController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/**
 * Composition-time default reward-tier ladder. Not named at file-level by any primary source — a
 * documented composition default, held here rather than invented inside the domain package itself
 * (same convention as the admin app's `DEFAULT_FINANCE_POSTING_ACCOUNTS`).
 */
const DEFAULT_TIERS: readonly RewardTier[] = [
  RewardTier.create("bronze", 0),
  RewardTier.create("silver", 500),
  RewardTier.create("gold", 2_000),
];

/** Composition root for the Loyalty context — wires the slice with in-memory adapters. */
export function wireLoyalty(deps: LoyaltyWiringDeps): WiredLoyalty {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new LoyaltyEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "loyalty",
  });
  const context = rootEventContext(deps.idGenerator);
  const tiers = deps.tiers ?? DEFAULT_TIERS;

  const accounts = new InMemoryLoyaltyAccountRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();

  const loyaltyDeps = {
    accounts,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
    tiers,
  };

  const controller = new LoyaltyController({
    openAccount: new OpenAccount(loyaltyDeps),
    advanceAccount: new AdvanceAccount(loyaltyDeps),
    earnPoints: new EarnPoints(loyaltyDeps),
    spendPoints: new SpendPoints(loyaltyDeps),
    recordCashback: new RecordCashback(loyaltyDeps),
    redeemReward: new RedeemReward(loyaltyDeps),
    completeReferral: new CompleteReferral(loyaltyDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of LOYALTY_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    loyalty: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
