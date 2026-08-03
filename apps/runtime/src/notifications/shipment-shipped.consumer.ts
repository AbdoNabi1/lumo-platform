import type { IntegrationEvent } from "@platform/domain-events";
import type { EventHandler } from "@platform/messaging";
import type { CreateNotification } from "@platform/notifications";
import type { GetOrder } from "@platform/orders";
import type { Logger } from "@platform/utils";

/** The slice of `shipping.carrier.accepted`'s payload (`ShipmentTransitionedData`) this consumer needs. */
export interface ShipmentCarrierAcceptedPayload {
  readonly shipmentId: string;
  readonly orderRef: string;
  readonly trackingNumber?: string;
}

export interface ShipmentShippedConsumerDeps {
  readonly createNotification: CreateNotification;
  readonly getOrder: GetOrder;
  readonly logger: Logger;
}

/**
 * Customer Purchase Flow (Integration Sprint — Shipping→Notifications leg, architecture correction
 * 2026-07-26): `shipping.carrier.accepted` → `CreateNotification`. Notifications consumes Shipping's
 * OWN published event directly — never a carrier API (Shipping is the sole owner of carrier
 * integration; this consumer never touches a `CarrierProviderPort`).
 *
 * Composed in `apps/runtime` rather than inside either `services/notifications` or `services/orders`:
 * it genuinely needs BOTH (Shipment carries no `customerRef` by design, see `ShipmentReference`'s
 * doc — Orders is the one aggregate that owns customer identity on the purchase, per the user's own
 * "add customerRef only if genuinely required" directive), and `no-cross-service-internals`
 * (`.dependency-cruiser.cjs`) forbids one service importing another's barrel — only an app may
 * compose two services' typed use cases together (same reason `RuntimePurchaseSagaActivities` lives
 * here, not inside any one context).
 */
export class ShipmentShippedConsumer implements EventHandler<ShipmentCarrierAcceptedPayload> {
  readonly eventType = "shipping.carrier.accepted";
  readonly eventVersion = 1;
  private readonly deps: ShipmentShippedConsumerDeps;

  constructor(deps: ShipmentShippedConsumerDeps) {
    this.deps = deps;
  }

  async handle(event: IntegrationEvent<ShipmentCarrierAcceptedPayload>): Promise<void> {
    const order = await this.deps.getOrder.execute({ orderId: event.payload.orderRef });
    if (!order.ok) throw order.error;

    const result = await this.deps.createNotification.execute({
      idempotencyKey: `shipment-shipped-${event.payload.shipmentId}`,
      sourceRef: event.payload.orderRef,
      recipient: { recipientRef: order.value.customerRef },
      channels: ["email"],
      template: {
        templateKey: "shipment-shipped",
        bodyTemplate: "Your order {{orderRef}} has shipped.",
      },
      variables: {
        orderRef: order.value.orderNumber,
        ...(event.payload.trackingNumber !== undefined ? { trackingNumber: event.payload.trackingNumber } : {}),
      },
    });
    if (result.ok) {
      this.deps.logger.info("shipment-shipped notification sent", {
        orderRef: event.payload.orderRef,
        shipmentId: event.payload.shipmentId,
        messageId: event.messageId,
      });
      return;
    }
    throw result.error;
  }
}
