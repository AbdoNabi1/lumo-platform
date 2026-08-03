import type { IntegrationEvent } from "@platform/domain-events";
import type { EventHandler } from "@platform/messaging";
import type { Logger } from "@platform/utils";
import type { CreateFulfillment } from "../application/create-fulfillment.use-case";

/** The line-item slice of `orders.order.payment_received`'s payload (`OrderTransitionedData`). */
export interface OrderPaymentReceivedPayload {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly items: readonly { readonly productRef: string; readonly quantity: number }[];
}

export interface OrderPaymentReceivedConsumerDeps {
  readonly createFulfillment: CreateFulfillment;
  readonly logger: Logger;
}

/**
 * Customer Purchase Flow (Integration Sprint): `orders.order.payment_received` → `CreateFulfillment`.
 * Fulfillment owns creating its own record off an order's line snapshots; Orders never reaches into
 * Fulfillment directly. Mirrors `services/orders`' own `PaymentCapturedConsumer` — the established
 * cross-context-via-Kafka pattern this codebase already uses for `payments.payment_intent.captured`
 * → `MarkOrderPaid`.
 *
 * Idempotency: `CreateFulfillment` mints a NEW fulfillment id on every call (unlike `MarkOrderPaid`'s
 * terminal-state guard, there is no domain-level duplicate detection here), so this consumer relies
 * entirely on the runtime's own `ProcessedEventStore` inbox (ADR-0003) — a message already marked
 * processed is never redelivered to `handle` at all. Any error reaching this handler is a genuine
 * failure, not a benign duplicate.
 */
export class OrderPaymentReceivedConsumer implements EventHandler<OrderPaymentReceivedPayload> {
  readonly eventType = "orders.order.payment_received";
  readonly eventVersion = 1;
  private readonly deps: OrderPaymentReceivedConsumerDeps;

  constructor(deps: OrderPaymentReceivedConsumerDeps) {
    this.deps = deps;
  }

  async handle(event: IntegrationEvent<OrderPaymentReceivedPayload>): Promise<void> {
    const result = await this.deps.createFulfillment.execute({
      orderRef: event.payload.orderId,
      items: event.payload.items,
    });
    if (result.ok) {
      this.deps.logger.info("fulfillment order created from payment_received", {
        orderId: event.payload.orderId,
        fulfillmentId: result.value.fulfillmentId,
        messageId: event.messageId,
      });
      return;
    }
    throw result.error;
  }
}
