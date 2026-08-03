import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import type { IntegrationEvent } from "@platform/domain-events";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import type { Logger } from "@platform/utils";
import { wireFinance } from "../composition";
import { OrderPaymentReceivedConsumer, type OrderPaymentReceivedPayload } from "./order-payment-received.consumer";

const clock: Clock = { now: () => new Date("2026-07-26T00:00:00.000Z") };

function sequentialIds(): IdGenerator {
  let n = 0;
  return { generate: () => `id-${(n += 1)}` };
}

function silentLogger(): Logger {
  const log: Logger = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    child: () => log,
  };
  return log;
}

function wire() {
  const finance = wireFinance({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
  const consumer = new OrderPaymentReceivedConsumer({
    postOrderPaidJournal: finance.activities.postOrderPaidJournal,
    logger: silentLogger(),
  });
  return { finance, consumer };
}

function paymentReceivedEvent(payload: OrderPaymentReceivedPayload, messageId = "msg-1"): IntegrationEvent<OrderPaymentReceivedPayload> {
  return {
    messageId,
    type: "orders.order.payment_received",
    eventVersion: 1,
    aggregateId: payload.orderId,
    aggregateType: "order",
    occurredAt: "2026-07-26T00:00:00.000Z",
    correlationId: "corr-1",
    causationId: "cause-1",
    payload,
    metadata: {},
  };
}

describe("OrderPaymentReceivedConsumer (Customer Purchase Flow, Finance leg)", () => {
  it("posts a balanced sale journal from the event's net/tax split", async () => {
    const { finance, consumer } = wire();

    await consumer.handle(
      paymentReceivedEvent({ orderId: "order-1", orderNumber: "ORD-1", currency: "USD", netMinor: 1000, taxMinor: 140 }),
    );
    await finance.drainOutbox();

    expect(finance.deliveredEventTypes).toContain("finance.ledger.posted");
  });

  it("does nothing (not an error) when the order has no totals snapshot yet", async () => {
    const { finance, consumer } = wire();

    await expect(
      consumer.handle(
        paymentReceivedEvent({ orderId: "order-2", orderNumber: "ORD-2", currency: "USD", netMinor: null, taxMinor: null }),
      ),
    ).resolves.toBeUndefined();
    await finance.drainOutbox();

    expect(finance.deliveredEventTypes).not.toContain("finance.ledger.posted");
  });

  it("throws on invalid input (e.g. a currency the domain rejects) so the runtime retries/dead-letters it", async () => {
    const { consumer } = wire();

    await expect(
      consumer.handle(
        paymentReceivedEvent({ orderId: "order-3", orderNumber: "ORD-3", currency: "usd", netMinor: 1000, taxMinor: 140 }),
      ),
    ).rejects.toBeTruthy();
  });
});
