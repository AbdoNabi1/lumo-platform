import type { IntegrationEvent } from "@platform/domain-events";
import type { EventHandler } from "@platform/messaging";
import type { Logger } from "@platform/utils";
import type { PostOrderPaidJournal } from "../application/post-order-paid-journal.use-case";

/** The revenue-recognition slice of `orders.order.payment_received`'s payload (`OrderTransitionedData`). */
export interface OrderPaymentReceivedPayload {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly currency: string;
  readonly netMinor: number | null;
  readonly taxMinor: number | null;
}

export interface OrderPaymentReceivedConsumerDeps {
  readonly postOrderPaidJournal: PostOrderPaidJournal;
  readonly logger: Logger;
}

/**
 * Customer Purchase Flow (Integration Sprint — Finance leg): `orders.order.payment_received` →
 * `PostOrderPaidJournal` (revenue recognition). This is the missing wiring the M4 consumers
 * (`FinanceConsumers.onOrderPaid`) were built for but never reached: the pure translation existed,
 * nothing called it. Mirrors `services/fulfillment`'s own `OrderPaymentReceivedConsumer` — each
 * consuming context owns its own reaction to the same upstream event.
 *
 * `netMinor`/`taxMinor` are `null` for an order with no checkout totals snapshot (the legacy
 * `Order.place()` path) — there is nothing to post yet without a net/tax split, so this is a
 * legitimate no-op (like `FinanceConsumers.onOrderPlaced`/`onPriceChanged`), not an error.
 *
 * Idempotency: like Fulfillment's `CreateFulfillment`, `JournalRepository.append` has no
 * domain-level duplicate detection (the ledger is append-only by design) — this consumer relies on
 * the runtime's own `ProcessedEventStore` inbox (ADR-0003) to guarantee at-most-once delivery to
 * `handle`. A redelivered message never reaches this handler at all.
 */
export class OrderPaymentReceivedConsumer implements EventHandler<OrderPaymentReceivedPayload> {
  readonly eventType = "orders.order.payment_received";
  readonly eventVersion = 1;
  private readonly deps: OrderPaymentReceivedConsumerDeps;

  constructor(deps: OrderPaymentReceivedConsumerDeps) {
    this.deps = deps;
  }

  async handle(event: IntegrationEvent<OrderPaymentReceivedPayload>): Promise<void> {
    const { netMinor, taxMinor } = event.payload;
    if (netMinor === null || taxMinor === null) {
      this.deps.logger.info("payment_received has no totals snapshot — nothing to recognise yet", {
        orderId: event.payload.orderId,
        messageId: event.messageId,
      });
      return;
    }

    const result = await this.deps.postOrderPaidJournal.execute({
      orderRef: event.payload.orderId,
      currency: event.payload.currency,
      netMinor,
      taxMinor,
      occurredAt: new Date(event.occurredAt),
    });
    if (result.ok) {
      this.deps.logger.info("sale journal posted", {
        orderId: event.payload.orderId,
        journalId: result.value.journalId,
        messageId: event.messageId,
      });
      return;
    }
    throw result.error;
  }
}
