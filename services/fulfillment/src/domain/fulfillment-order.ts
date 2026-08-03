import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { FulfillmentTransitioned } from "./events/fulfillment-transitioned.event";
import { FulfillmentAttempt, type FulfillmentAttemptKind } from "./fulfillment-attempt";
import { type ShipmentReference, type TrackingNumber } from "./value-objects/fulfillment-refs";
import {
  canTransitionFulfillment,
  FulfillmentStatus,
  type FulfillmentStatusValue,
} from "./value-objects/fulfillment-status";
import type { FulfillmentItem } from "./value-objects/fulfillment-item";
import type { ShipmentPackage } from "./value-objects/shipment-package";

export type FulfillmentStatusType = FulfillmentStatusValue;

interface FulfillmentOrderProps {
  readonly orderRef: string;
  readonly items: readonly FulfillmentItem[];
  status: FulfillmentStatus;
  shipmentReference: ShipmentReference | null;
  trackingNumber: TrackingNumber | null;
  readonly packages: ShipmentPackage[];
  deliveredAt: Date | null;
  readonly attempts: FulfillmentAttempt[];
}

/**
 * The fulfillment lifecycle aggregate — the source of truth for HOW an order is picked, packed, and
 * handed off for shipment. Status is explicit + validated (the transition table); each transition
 * appends a {@link FulfillmentAttempt} and raises the canonical `fulfillment.<status>` event. It holds a
 * reference to the shipment it requested + delivery status. It NEVER reserves/modifies inventory,
 * modifies orders, captures payment, or calculates prices/taxes/shipping costs — and it NEVER talks to
 * a carrier: Shipping (the bounded context) owns all carrier integration exclusively (architecture
 * correction, 2026-07-26); Fulfillment only knows the opaque `ShipmentReference` Shipping hands back.
 */
export class FulfillmentOrder extends AggregateRoot<FulfillmentOrderProps> {
  static create(
    id: UniqueEntityId,
    orderRef: string,
    items: readonly FulfillmentItem[],
    eventId: string,
    occurredAt: Date,
  ): FulfillmentOrder {
    if (orderRef.trim().length === 0)
      throw new BusinessRuleError("A fulfillment needs an order reference");
    if (items.length === 0) throw new BusinessRuleError("A fulfillment needs at least one item");
    const order = new FulfillmentOrder(
      {
        orderRef,
        items: [...items],
        status: FulfillmentStatus.created(),
        shipmentReference: null,
        trackingNumber: null,
        packages: [],
        deliveredAt: null,
        attempts: [],
      },
      id,
    );
    order.record("transition", "created", eventId, occurredAt);
    order.emitTransition("created", eventId, occurredAt);
    return order;
  }

  /** Rebuilds a persisted fulfillment — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    orderRef: string,
    items: readonly FulfillmentItem[],
    status: FulfillmentStatus,
    version: number,
    extras: {
      readonly shipmentReference?: ShipmentReference;
      readonly trackingNumber?: TrackingNumber;
      readonly packages?: readonly ShipmentPackage[];
      readonly deliveredAt?: Date;
      readonly attempts?: readonly FulfillmentAttempt[];
    } = {},
  ): FulfillmentOrder {
    return new FulfillmentOrder(
      {
        orderRef,
        items: [...items],
        status,
        shipmentReference: extras.shipmentReference ?? null,
        trackingNumber: extras.trackingNumber ?? null,
        packages: [...(extras.packages ?? [])],
        deliveredAt: extras.deliveredAt ?? null,
        attempts: [...(extras.attempts ?? [])],
      },
      id,
      version,
    );
  }

  /** Advances to `to` if the lifecycle allows it; records the attempt + raises the canonical event. */
  transition(
    to: FulfillmentStatusValue,
    eventId: string,
    occurredAt: Date,
    kind: FulfillmentAttemptKind = "transition",
  ): void {
    if (!canTransitionFulfillment(this.props.status.value, to)) {
      throw new BusinessRuleError(
        `Fulfillment cannot transition from "${this.props.status.value}" to "${to}"`,
      );
    }
    this.props.status = FulfillmentStatus.from(to);
    if (to === "delivered") this.props.deliveredAt = occurredAt;
    this.record(kind, to, eventId, occurredAt);
    this.emitTransition(to, eventId, occurredAt);
  }

  requestReservation(eventId: string, occurredAt: Date): void {
    this.transition("reservation_requested", eventId, occurredAt, "reservation");
  }
  confirmReservation(eventId: string, occurredAt: Date): void {
    this.transition("reservation_confirmed", eventId, occurredAt, "reservation");
  }
  failReservation(eventId: string, occurredAt: Date): void {
    this.transition("reservation_failed", eventId, occurredAt, "reservation");
  }
  startPicking(eventId: string, occurredAt: Date): void {
    this.transition("picking_started", eventId, occurredAt);
  }
  completePicking(eventId: string, occurredAt: Date): void {
    this.transition("picking_completed", eventId, occurredAt);
  }
  startPacking(eventId: string, occurredAt: Date): void {
    this.transition("packing_started", eventId, occurredAt);
  }
  completePacking(eventId: string, occurredAt: Date): void {
    this.transition("packing_completed", eventId, occurredAt);
  }
  dispatch(eventId: string, occurredAt: Date): void {
    this.transition("shipment_dispatched", eventId, occurredAt, "shipment");
  }
  markInTransit(eventId: string, occurredAt: Date): void {
    this.transition("in_transit", eventId, occurredAt);
  }
  markOutForDelivery(eventId: string, occurredAt: Date): void {
    this.transition("out_for_delivery", eventId, occurredAt);
  }
  markDelivered(eventId: string, occurredAt: Date): void {
    this.transition("delivered", eventId, occurredAt);
  }
  markDeliveryFailed(eventId: string, occurredAt: Date): void {
    this.transition("delivery_failed", eventId, occurredAt);
  }
  markReturned(eventId: string, occurredAt: Date): void {
    this.transition("returned", eventId, occurredAt);
  }
  cancel(eventId: string, occurredAt: Date): void {
    this.transition("cancelled", eventId, occurredAt);
  }
  close(eventId: string, occurredAt: Date): void {
    this.transition("closed", eventId, occurredAt);
  }

  /** Records that Shipping accepted the shipment request + the packages, and moves to `shipment_created`. */
  createShipment(
    shipmentReference: ShipmentReference,
    packages: readonly ShipmentPackage[],
    eventId: string,
    occurredAt: Date,
  ): void {
    if (!canTransitionFulfillment(this.props.status.value, "shipment_created")) {
      throw new BusinessRuleError(`Cannot create a shipment from "${this.props.status.value}"`);
    }
    this.props.shipmentReference = shipmentReference;
    for (const pkg of packages) this.props.packages.push(pkg);
    this.props.status = FulfillmentStatus.from("shipment_created");
    this.record("shipment", "shipment_created", eventId, occurredAt);
    this.emitTransition("shipment_created", eventId, occurredAt);
  }

  /** Assigns the carrier tracking number and moves to `tracking_assigned`. */
  assignTracking(trackingNumber: TrackingNumber, eventId: string, occurredAt: Date): void {
    if (!canTransitionFulfillment(this.props.status.value, "tracking_assigned")) {
      throw new BusinessRuleError(`Cannot assign tracking from "${this.props.status.value}"`);
    }
    this.props.trackingNumber = trackingNumber;
    this.props.status = FulfillmentStatus.from("tracking_assigned");
    this.record("shipment", "tracking_assigned", eventId, occurredAt);
    this.emitTransition("tracking_assigned", eventId, occurredAt);
  }

  /** Records a (deduplicated) carrier webhook — replay-safe idempotency is enforced by the use case/port. */
  recordCarrierWebhook(kind: string, eventId: string, occurredAt: Date): void {
    this.record("carrier_webhook", kind, eventId, occurredAt);
  }

  get orderRef(): string {
    return this.props.orderRef;
  }
  get items(): readonly FulfillmentItem[] {
    return this.props.items;
  }
  get status(): FulfillmentStatus {
    return this.props.status;
  }
  get shipmentReference(): ShipmentReference | null {
    return this.props.shipmentReference;
  }
  get trackingNumber(): TrackingNumber | null {
    return this.props.trackingNumber;
  }
  get packages(): readonly ShipmentPackage[] {
    return this.props.packages;
  }
  get deliveredAt(): Date | null {
    return this.props.deliveredAt;
  }
  get attempts(): readonly FulfillmentAttempt[] {
    return this.props.attempts;
  }

  private record(
    kind: FulfillmentAttemptKind,
    status: string,
    eventId: string,
    occurredAt: Date,
  ): void {
    this.props.attempts.push(
      FulfillmentAttempt.create(UniqueEntityId.from(`${eventId}-att`), kind, status, occurredAt),
    );
  }

  private emitTransition(status: FulfillmentStatusValue, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new FulfillmentTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        {
          orderRef: this.props.orderRef,
          status,
          ...(this.props.trackingNumber ? { trackingNumber: this.props.trackingNumber.value } : {}),
          ...(this.props.shipmentReference
            ? { shipmentRef: this.props.shipmentReference.shipmentRef }
            : {}),
        },
      ),
    );
  }
}
