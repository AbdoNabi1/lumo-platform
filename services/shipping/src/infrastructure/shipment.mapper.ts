import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Shipment } from "../domain/shipment";
import { ShippingAttempt, type ShippingAttemptKind } from "../domain/shipping-attempt";
import { TrackingEvent } from "../domain/tracking-event";
import { Carrier, CarrierService } from "../domain/value-objects/carrier";
import { DeliveryEstimate } from "../domain/value-objects/delivery-estimate";
import { ShipmentPackage } from "../domain/value-objects/shipment-package";
import { ShipmentStatus, type ShipmentStatusValue } from "../domain/value-objects/shipment-status";
import { ShippingLabel } from "../domain/value-objects/shipping-label";
import { TrackingNumber } from "../domain/value-objects/tracking-number";

export interface ShipmentRow {
  readonly id: string;
  readonly fulfillmentRef: string;
  readonly orderRef: string;
  readonly carrier: string;
  readonly service: string;
  readonly status: string;
  readonly label: unknown;
  readonly trackingNumber: string | null;
  readonly packages: unknown;
  readonly trackingEvents: unknown;
  readonly deliveryEstimate: unknown;
  readonly deliveredAt: Date | null;
  readonly attempts: unknown;
  readonly version: number;
}

interface StoredPackage { readonly reference: string; readonly itemRefs: readonly string[]; readonly weightGrams?: number }
interface StoredTracking { readonly id: string; readonly code: string; readonly description?: string; readonly location?: string; readonly occurredAt: string }
interface StoredAttempt { readonly id: string; readonly kind: string; readonly status: string; readonly occurredAt: string }
interface StoredLabel { readonly labelId: string; readonly trackingNumber: string; readonly format?: string }
interface StoredEstimate { readonly earliestAt: string; readonly latestAt: string }

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt shipment row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Persistence ↔ aggregate mapping for {@link Shipment}. Mapping only — no I/O. */
export class ShipmentMapper {
  static toDomain(row: ShipmentRow): Shipment {
    const packages = toArray(row.packages).map((raw) => {
      const p = raw as StoredPackage;
      return must(ShipmentPackage.create(p.reference, p.itemRefs, p.weightGrams), "package");
    });
    const trackingEvents = toArray(row.trackingEvents).map((raw) => {
      const t = raw as StoredTracking;
      return TrackingEvent.create(UniqueEntityId.from(t.id), t.code, new Date(t.occurredAt), {
        ...(t.description !== undefined ? { description: t.description } : {}),
        ...(t.location !== undefined ? { location: t.location } : {}),
      });
    });
    const attempts = toArray(row.attempts).map((raw) => {
      const a = raw as StoredAttempt;
      return ShippingAttempt.create(UniqueEntityId.from(a.id), a.kind as ShippingAttemptKind, a.status, new Date(a.occurredAt));
    });
    const label =
      row.label !== null && typeof row.label === "object" && "labelId" in row.label ? (row.label as StoredLabel) : null;
    const estimate =
      row.deliveryEstimate !== null && typeof row.deliveryEstimate === "object" && "earliestAt" in row.deliveryEstimate
        ? (row.deliveryEstimate as StoredEstimate)
        : null;

    return Shipment.reconstitute(
      UniqueEntityId.from(row.id),
      {
        fulfillmentRef: row.fulfillmentRef,
        orderRef: row.orderRef,
        carrier: Carrier.from(row.carrier),
        service: CarrierService.from(row.service),
        packages,
        status: ShipmentStatus.from(row.status as ShipmentStatusValue),
        version: row.version,
      },
      {
        ...(label ? { label: ShippingLabel.from({ labelId: label.labelId, trackingNumber: label.trackingNumber, ...(label.format !== undefined ? { format: label.format } : {}) }) } : {}),
        ...(row.trackingNumber !== null ? { trackingNumber: TrackingNumber.from(row.trackingNumber) } : {}),
        trackingEvents,
        ...(estimate ? { deliveryEstimate: DeliveryEstimate.from({ earliestAt: new Date(estimate.earliestAt), latestAt: new Date(estimate.latestAt) }) } : {}),
        ...(row.deliveredAt !== null ? { deliveredAt: row.deliveredAt } : {}),
        attempts,
      },
    );
  }

  static toRow(shipment: Shipment, tenantId: string) {
    return { id: shipment.id.toString(), tenantId, version: 1, ...ShipmentMapper.fields(shipment) };
  }

  /** Mutable state written on the optimistic-locking update path. */
  static toUpdate(shipment: Shipment) {
    return ShipmentMapper.fields(shipment);
  }

  private static fields(shipment: Shipment) {
    const label = shipment.label;
    const estimate = shipment.deliveryEstimate;
    return {
      fulfillmentRef: shipment.fulfillmentRef,
      orderRef: shipment.orderRef,
      carrier: shipment.carrier.code,
      service: shipment.service.code,
      status: shipment.status.value,
      label: label === null ? {} : { labelId: label.labelId, trackingNumber: label.trackingNumber, ...(label.format !== undefined ? { format: label.format } : {}) },
      trackingNumber: shipment.trackingNumber?.value ?? null,
      packages: shipment.packages.map((p) => ({ reference: p.reference, itemRefs: [...p.itemRefs], ...(p.weightGrams !== undefined ? { weightGrams: p.weightGrams } : {}) })),
      trackingEvents: shipment.trackingEvents.map((t) => ({ id: t.id.toString(), code: t.code, ...(t.description !== undefined ? { description: t.description } : {}), ...(t.location !== undefined ? { location: t.location } : {}), occurredAt: t.occurredAt.toISOString() })),
      deliveryEstimate: estimate === null ? {} : { earliestAt: estimate.earliestAt.toISOString(), latestAt: estimate.latestAt.toISOString() },
      deliveredAt: shipment.deliveredAt,
      attempts: shipment.attempts.map((a) => ({ id: a.id.toString(), kind: a.kind, status: a.status, occurredAt: a.occurredAt.toISOString() })),
    };
  }
}
