import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { ShipmentTransitioned, type ShippingEventName } from "./events/shipment-transitioned.event";
import { ShippingAttempt, type ShippingAttemptKind } from "./shipping-attempt";
import { TrackingEvent } from "./tracking-event";
import type { Carrier, CarrierService } from "./value-objects/carrier";
import type { DeliveryEstimate } from "./value-objects/delivery-estimate";
import type { ShipmentPackage } from "./value-objects/shipment-package";
import { canTransitionShipment, ShipmentStatus, type ShipmentStatusValue } from "./value-objects/shipment-status";
import type { ShippingLabel } from "./value-objects/shipping-label";
import type { TrackingNumber } from "./value-objects/tracking-number";

/** The canonical integration-event name each lifecycle status publishes (3-segment `<context>.<aggregate>.<event>`). */
const STATUS_EVENT_NAME: Readonly<Record<ShipmentStatusValue, ShippingEventName>> = {
  created: "shipping.shipment.created",
  label_created: "shipping.label.created",
  label_voided: "shipping.label.voided",
  cancelled: "shipping.shipment.cancelled",
  carrier_accepted: "shipping.carrier.accepted",
  carrier_rejected: "shipping.carrier.rejected",
  in_transit: "shipping.shipment.in_transit",
  out_for_delivery: "shipping.shipment.out_for_delivery",
  delivered: "shipping.shipment.delivered",
  delivery_failed: "shipping.shipment.delivery_failed",
  returned: "shipping.shipment.returned",
  exception: "shipping.shipment.exception",
  closed: "shipping.shipment.closed",
};

/** Where `retry()` sends a recoverable shipment, by current status. */
const RETRY_TARGET: Readonly<Partial<Record<ShipmentStatusValue, ShipmentStatusValue>>> = {
  carrier_rejected: "label_created",
  delivery_failed: "out_for_delivery",
  exception: "in_transit",
};

interface ShipmentProps {
  readonly fulfillmentRef: string;
  readonly orderRef: string;
  readonly carrier: Carrier;
  readonly service: CarrierService;
  readonly packages: ShipmentPackage[];
  status: ShipmentStatus;
  label: ShippingLabel | null;
  trackingNumber: TrackingNumber | null;
  readonly trackingEvents: TrackingEvent[];
  deliveryEstimate: DeliveryEstimate | null;
  deliveredAt: Date | null;
  readonly attempts: ShippingAttempt[];
}

/**
 * The carrier-shipment lifecycle aggregate — the source of truth for HOW a shipment travels with a carrier.
 * Status is explicit + validated (the transition table); each lifecycle fact appends a {@link ShippingAttempt}
 * and raises the canonical `shipping.*` event. It holds the carrier reference, shipping label, tracking history
 * and delivery estimate. It NEVER modifies orders, fulfillment or inventory, captures payment, or calculates
 * prices/taxes/checkout totals — it references those contexts through outbound ports only, and carrier
 * integration is provider-agnostic (no carrier logic here).
 */
export class Shipment extends AggregateRoot<ShipmentProps> {
  static create(
    id: UniqueEntityId,
    input: {
      readonly fulfillmentRef: string;
      readonly orderRef: string;
      readonly carrier: Carrier;
      readonly service: CarrierService;
      readonly packages: readonly ShipmentPackage[];
    },
    eventId: string,
    occurredAt: Date,
  ): Shipment {
    if (input.fulfillmentRef.trim().length === 0) throw new BusinessRuleError("A shipment needs a fulfillment reference");
    if (input.packages.length === 0) throw new BusinessRuleError("A shipment needs at least one package");
    const shipment = new Shipment(
      {
        fulfillmentRef: input.fulfillmentRef,
        orderRef: input.orderRef,
        carrier: input.carrier,
        service: input.service,
        packages: [...input.packages],
        status: ShipmentStatus.created(),
        label: null,
        trackingNumber: null,
        trackingEvents: [],
        deliveryEstimate: null,
        deliveredAt: null,
        attempts: [],
      },
      id,
    );
    shipment.record("transition", "created", eventId, occurredAt);
    shipment.emit("shipping.shipment.created", eventId, occurredAt);
    return shipment;
  }

  /** Rebuilds a persisted shipment — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    base: {
      readonly fulfillmentRef: string;
      readonly orderRef: string;
      readonly carrier: Carrier;
      readonly service: CarrierService;
      readonly packages: readonly ShipmentPackage[];
      readonly status: ShipmentStatus;
      readonly version: number;
    },
    extras: {
      readonly label?: ShippingLabel;
      readonly trackingNumber?: TrackingNumber;
      readonly trackingEvents?: readonly TrackingEvent[];
      readonly deliveryEstimate?: DeliveryEstimate;
      readonly deliveredAt?: Date;
      readonly attempts?: readonly ShippingAttempt[];
    } = {},
  ): Shipment {
    return new Shipment(
      {
        fulfillmentRef: base.fulfillmentRef,
        orderRef: base.orderRef,
        carrier: base.carrier,
        service: base.service,
        packages: [...base.packages],
        status: base.status,
        label: extras.label ?? null,
        trackingNumber: extras.trackingNumber ?? null,
        trackingEvents: [...(extras.trackingEvents ?? [])],
        deliveryEstimate: extras.deliveryEstimate ?? null,
        deliveredAt: extras.deliveredAt ?? null,
        attempts: [...(extras.attempts ?? [])],
      },
      id,
      base.version,
    );
  }

  /** Advances to `to` if the lifecycle allows it; records the attempt + raises the status's canonical event. */
  transition(to: ShipmentStatusValue, eventId: string, occurredAt: Date, kind: ShippingAttemptKind = "transition"): void {
    this.applyTransition(to, STATUS_EVENT_NAME[to], eventId, occurredAt, kind);
  }

  /** Records the purchased carrier label + tracking number and moves to `label_created`. */
  createLabel(label: ShippingLabel, trackingNumber: TrackingNumber, eventId: string, occurredAt: Date): void {
    this.guard("label_created");
    this.props.label = label;
    this.props.trackingNumber = trackingNumber;
    this.applyTransition("label_created", "shipping.label.created", eventId, occurredAt, "label");
  }

  /** Voids the carrier label and moves to `label_voided`. */
  voidLabel(eventId: string, occurredAt: Date): void {
    this.transition("label_voided", eventId, occurredAt, "label");
  }

  cancel(eventId: string, occurredAt: Date): void { this.transition("cancelled", eventId, occurredAt); }
  markCarrierAccepted(eventId: string, occurredAt: Date): void { this.transition("carrier_accepted", eventId, occurredAt, "carrier"); }
  markCarrierRejected(eventId: string, occurredAt: Date): void { this.transition("carrier_rejected", eventId, occurredAt, "carrier"); }
  markInTransit(eventId: string, occurredAt: Date): void { this.transition("in_transit", eventId, occurredAt); }
  markOutForDelivery(eventId: string, occurredAt: Date): void { this.transition("out_for_delivery", eventId, occurredAt); }
  markDelivered(eventId: string, occurredAt: Date): void { this.transition("delivered", eventId, occurredAt); }
  markDeliveryFailed(eventId: string, occurredAt: Date): void { this.transition("delivery_failed", eventId, occurredAt); }
  markReturnedToSender(eventId: string, occurredAt: Date): void { this.transition("returned", eventId, occurredAt); }
  raiseException(eventId: string, occurredAt: Date): void { this.transition("exception", eventId, occurredAt); }
  close(eventId: string, occurredAt: Date): void { this.transition("closed", eventId, occurredAt); }

  /** Records the carrier's delivery estimate (a reference; no SLA/rate is computed). */
  setDeliveryEstimate(estimate: DeliveryEstimate): void {
    this.props.deliveryEstimate = estimate;
  }

  /**
   * Retries a recoverable shipment — from `carrier_rejected`/`delivery_failed`/`exception` back to a valid next
   * status. Emits `shipping.shipment.retried` (retry-safe: the caller uses a carrier idempotency key).
   */
  retry(eventId: string, occurredAt: Date): void {
    const target = RETRY_TARGET[this.props.status.value];
    if (target === undefined) {
      throw new BusinessRuleError(`Shipment cannot be retried from "${this.props.status.value}"`);
    }
    this.applyTransition(target, "shipping.shipment.retried", eventId, occurredAt, "transition");
  }

  /**
   * Appends a carrier tracking scan to the history and raises `shipping.tracking.updated`. The shipment status
   * is unchanged (a lifecycle transition is a separate, validated step). Replay-safety for webhooks is enforced
   * by the use case/port.
   */
  addTrackingEvent(code: string, eventId: string, occurredAt: Date, extras: { readonly description?: string; readonly location?: string } = {}): void {
    this.props.trackingEvents.push(TrackingEvent.create(UniqueEntityId.from(`${eventId}-trk`), code, occurredAt, extras));
    this.record("tracking", code, eventId, occurredAt);
    this.emit("shipping.tracking.updated", eventId, occurredAt);
  }

  get fulfillmentRef(): string { return this.props.fulfillmentRef; }
  get orderRef(): string { return this.props.orderRef; }
  get carrier(): Carrier { return this.props.carrier; }
  get service(): CarrierService { return this.props.service; }
  get packages(): readonly ShipmentPackage[] { return this.props.packages; }
  get status(): ShipmentStatus { return this.props.status; }
  get label(): ShippingLabel | null { return this.props.label; }
  get trackingNumber(): TrackingNumber | null { return this.props.trackingNumber; }
  get trackingEvents(): readonly TrackingEvent[] { return this.props.trackingEvents; }
  get deliveryEstimate(): DeliveryEstimate | null { return this.props.deliveryEstimate; }
  get deliveredAt(): Date | null { return this.props.deliveredAt; }
  get attempts(): readonly ShippingAttempt[] { return this.props.attempts; }

  private applyTransition(to: ShipmentStatusValue, event: ShippingEventName, eventId: string, occurredAt: Date, kind: ShippingAttemptKind): void {
    this.guard(to);
    this.props.status = ShipmentStatus.from(to);
    if (to === "delivered") this.props.deliveredAt = occurredAt;
    this.record(kind, to, eventId, occurredAt);
    this.emit(event, eventId, occurredAt);
  }

  private guard(to: ShipmentStatusValue): void {
    if (!canTransitionShipment(this.props.status.value, to)) {
      throw new BusinessRuleError(`Shipment cannot transition from "${this.props.status.value}" to "${to}"`);
    }
  }

  private record(kind: ShippingAttemptKind, status: string, eventId: string, occurredAt: Date): void {
    this.props.attempts.push(ShippingAttempt.create(UniqueEntityId.from(`${eventId}-att`), kind, status, occurredAt));
  }

  private emit(event: ShippingEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new ShipmentTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        {
          shipmentId: this.id.toString(),
          fulfillmentRef: this.props.fulfillmentRef,
          orderRef: this.props.orderRef,
          event,
          status: this.props.status.value,
          carrier: this.props.carrier.code,
          service: this.props.service.code,
          ...(this.props.trackingNumber ? { trackingNumber: this.props.trackingNumber.value } : {}),
        },
      ),
    );
  }
}
