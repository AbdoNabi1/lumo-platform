import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { FulfillmentAttempt, type FulfillmentAttemptKind } from "../domain/fulfillment-attempt";
import { FulfillmentOrder } from "../domain/fulfillment-order";
import { ShipmentReference, TrackingNumber } from "../domain/value-objects/fulfillment-refs";
import { FulfillmentItem } from "../domain/value-objects/fulfillment-item";
import {
  FulfillmentStatus,
  type FulfillmentStatusValue,
} from "../domain/value-objects/fulfillment-status";
import { ShipmentPackage } from "../domain/value-objects/shipment-package";

export interface FulfillmentOrderRow {
  readonly id: string;
  readonly orderRef: string;
  readonly status: string;
  /** JSONB, `@map("carrier_reference")` (column name predates the architecture correction that moved
   *  all carrier knowledge to Shipping; repurposed to `{ shipmentRef }`, `{}` = unset — no migration
   *  needed, the column was always an opaque blob). */
  readonly carrierReference: unknown;
  readonly trackingNumber: string | null;
  readonly items: unknown;
  readonly packages: unknown;
  readonly deliveredAt: Date | null;
  readonly attempts: unknown;
  readonly version: number;
}

interface StoredItem {
  readonly productRef: string;
  readonly quantity: number;
}
interface StoredPackage {
  readonly reference: string;
  readonly itemRefs: readonly string[];
  readonly weightGrams?: number;
}
interface StoredAttempt {
  readonly id: string;
  readonly kind: string;
  readonly status: string;
  readonly occurredAt: string;
}
interface StoredShipmentReference {
  readonly shipmentRef: string;
}

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok)
    throw new UnexpectedError(`Corrupt fulfillment row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Persistence ↔ aggregate mapping for {@link FulfillmentOrder}. Mapping only — no I/O. */
export class FulfillmentOrderMapper {
  static toDomain(row: FulfillmentOrderRow): FulfillmentOrder {
    const items = toArray(row.items).map((raw) => {
      const i = raw as StoredItem;
      return must(FulfillmentItem.create(i.productRef, i.quantity), "item");
    });
    const packages = toArray(row.packages).map((raw) => {
      const p = raw as StoredPackage;
      return must(ShipmentPackage.create(p.reference, p.itemRefs, p.weightGrams), "package");
    });
    const attempts = toArray(row.attempts).map((raw) => {
      const a = raw as StoredAttempt;
      return FulfillmentAttempt.create(
        UniqueEntityId.from(a.id),
        a.kind as FulfillmentAttemptKind,
        a.status,
        new Date(a.occurredAt),
      );
    });
    const shipment =
      row.carrierReference !== null &&
      typeof row.carrierReference === "object" &&
      "shipmentRef" in row.carrierReference
        ? (row.carrierReference as StoredShipmentReference)
        : null;
    return FulfillmentOrder.reconstitute(
      UniqueEntityId.from(row.id),
      row.orderRef,
      items,
      FulfillmentStatus.from(row.status as FulfillmentStatusValue),
      row.version,
      {
        ...(shipment ? { shipmentReference: ShipmentReference.from(shipment.shipmentRef) } : {}),
        ...(row.trackingNumber !== null
          ? { trackingNumber: TrackingNumber.from(row.trackingNumber) }
          : {}),
        packages,
        ...(row.deliveredAt !== null ? { deliveredAt: row.deliveredAt } : {}),
        attempts,
      },
    );
  }

  static toRow(order: FulfillmentOrder, tenantId: string) {
    return {
      id: order.id.toString(),
      tenantId,
      version: 1,
      ...FulfillmentOrderMapper.fields(order),
    };
  }

  /** Mutable state written on the optimistic-locking update path. */
  static toUpdate(order: FulfillmentOrder) {
    return FulfillmentOrderMapper.fields(order);
  }

  private static fields(order: FulfillmentOrder) {
    const shipment = order.shipmentReference;
    return {
      orderRef: order.orderRef,
      status: order.status.value,
      carrierReference: shipment === null ? {} : { shipmentRef: shipment.shipmentRef },
      trackingNumber: order.trackingNumber?.value ?? null,
      items: order.items.map((i) => ({ productRef: i.productRef, quantity: i.quantity })),
      packages: order.packages.map((p) => ({
        reference: p.reference,
        itemRefs: [...p.itemRefs],
        ...(p.weightGrams !== undefined ? { weightGrams: p.weightGrams } : {}),
      })),
      deliveredAt: order.deliveredAt,
      attempts: order.attempts.map((a) => ({
        id: a.id.toString(),
        kind: a.kind,
        status: a.status,
        occurredAt: a.occurredAt.toISOString(),
      })),
    };
  }
}
