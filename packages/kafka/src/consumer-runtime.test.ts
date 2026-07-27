import { describe, expect, it } from "vitest";
import type { EachMessagePayload, Kafka } from "kafkajs";
import type { Clock } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import type { EventHandler, ProcessedEventStore } from "@platform/messaging";
import { InMemoryDeadLetterStore, InMemoryProcessedEventStore } from "@platform/messaging";
import type { TransactionalUnitOfWork } from "@platform/repository";
import type { Logger } from "@platform/utils";
import { KafkaConsumerRuntime } from "./consumer-runtime";
import { DeadLetterPublisher } from "./dead-letter-publisher";

type OrderPayload = { total: number };

/** Fake transaction context — a distinct object per `run` call, so tests can assert identity. */
type FakeTx = { readonly id: number };

/** Runs `work` immediately with a fresh fake tx — no real rollback semantics, just identity/count tracking. */
class FakeUnitOfWork implements TransactionalUnitOfWork<FakeTx> {
  runCount = 0;
  async run<T>(work: (tx: FakeTx) => Promise<T>): Promise<T> {
    this.runCount += 1;
    return work({ id: this.runCount });
  }
}

function silentLogger(): Logger {
  const log: Logger = {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
    child: () => log,
  };
  return log;
}

const clock: Clock = { now: () => new Date("2026-06-29T00:00:00.000Z") };
const serializer: EventSerializer = new InMemoryEventSerializer();
const noopPublisher = { publish: async () => {}, publishBatch: async () => {} };

/** Builds a fake `EachMessagePayload` for `handleMessage` — never touches `.kafka`, so no broker needed. */
function payload(total: number, messageId: string): EachMessagePayload {
  const envelope = {
    messageId,
    type: "orders.order.placed",
    eventVersion: 1,
    aggregateId: "order-1",
    aggregateType: "order",
    occurredAt: clock.now().toISOString(),
    correlationId: "c",
    causationId: "c",
    payload: { total },
    metadata: {},
  };
  const serialized = serializer.serialize(envelope);
  return {
    topic: "orders.order.placed.v1",
    partition: 0,
    message: {
      key: Buffer.from("order-1"),
      value: Buffer.from(serialized.data),
      headers: {
        type: Buffer.from(serialized.type),
        eventVersion: Buffer.from(String(serialized.eventVersion)),
        contentType: Buffer.from(serialized.contentType),
      },
      timestamp: "0",
      attributes: 0,
      offset: "0",
    },
    heartbeat: async () => {},
    pause: () => () => {},
  } as unknown as EachMessagePayload;
}

function baseDeps(overrides: Record<string, unknown> = {}) {
  return {
    kafka: {} as Kafka, // handleMessage never touches this
    serializer,
    consumerGroup: "orders.test",
    deadLetters: new DeadLetterPublisher({
      publisher: noopPublisher,
      store: new InMemoryDeadLetterStore(),
      clock,
    }),
    retryPublisher: noopPublisher,
    clock,
    logger: silentLogger(),
    ...overrides,
  };
}

describe("KafkaConsumerRuntime — opt-in atomic path (Sprint A0)", () => {
  it("handlers without handleAtomic are unaffected even when a unitOfWork is provided", async () => {
    const handled: number[] = [];
    const unitOfWork = new FakeUnitOfWork();
    const handler: EventHandler<OrderPayload, FakeTx> = {
      eventType: "orders.order.placed",
      eventVersion: 1,
      handle: async (event) => {
        handled.push(event.payload.total);
      },
    };
    const runtime = new KafkaConsumerRuntime({
      ...baseDeps(),
      handler,
      processedEvents: new InMemoryProcessedEventStore(),
      unitOfWork,
    });

    await runtime.handleMessage(payload(100, "evt-1"));

    expect(handled).toEqual([100]);
    expect(unitOfWork.runCount).toBe(0);
  });

  it("runs handleAtomic and the processed-marker write inside the same transaction", async () => {
    const receivedTx: FakeTx[] = [];
    const unitOfWork = new FakeUnitOfWork();
    const processedEvents = new InMemoryProcessedEventStore();
    const recordedTx: unknown[] = [];
    const spiedStore: ProcessedEventStore = {
      has: (id) => processedEvents.has(id),
      recordIfNew: (id, at, tx) => {
        recordedTx.push(tx);
        return processedEvents.recordIfNew(id, at, tx);
      },
    };
    const handler: EventHandler<OrderPayload, FakeTx> = {
      eventType: "orders.order.placed",
      eventVersion: 1,
      handle: async () => {
        throw new Error("should never be called — handleAtomic takes precedence");
      },
      handleAtomic: async (_event, tx) => {
        receivedTx.push(tx);
      },
    };
    const runtime = new KafkaConsumerRuntime({
      ...baseDeps(),
      handler,
      processedEvents: spiedStore,
      unitOfWork,
    });

    await runtime.handleMessage(payload(100, "evt-1"));

    expect(unitOfWork.runCount).toBe(1);
    expect(receivedTx).toEqual([{ id: 1 }]);
    expect(recordedTx).toEqual([{ id: 1 }]);
    expect(await processedEvents.has("evt-1")).toBe(true);
  });

  it("rolls back (never dead-letters/retries) when recordIfNew loses the race inside the transaction", async () => {
    const unitOfWork = new FakeUnitOfWork();
    const deadLetters = new InMemoryDeadLetterStore();
    let handleAtomicCalls = 0;
    const raceyStore: ProcessedEventStore = {
      has: async () => false,
      recordIfNew: async () => false, // always loses the race, simulating the closed window
    };
    const handler: EventHandler<OrderPayload, FakeTx> = {
      eventType: "orders.order.placed",
      eventVersion: 1,
      handle: async () => {
        throw new Error("should never be called");
      },
      handleAtomic: async () => {
        handleAtomicCalls += 1;
      },
    };
    const runtime = new KafkaConsumerRuntime({
      ...baseDeps({
        deadLetters: new DeadLetterPublisher({
          publisher: noopPublisher,
          store: deadLetters,
          clock,
        }),
      }),
      handler,
      processedEvents: raceyStore,
      unitOfWork,
    });

    await runtime.handleMessage(payload(100, "evt-1"));

    expect(handleAtomicCalls).toBe(1);
    expect(unitOfWork.runCount).toBe(1);
    expect(deadLetters.snapshot()).toHaveLength(0);
  });
});
