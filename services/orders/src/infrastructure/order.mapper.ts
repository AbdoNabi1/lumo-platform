import { Money, UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Order, type OrderTotalsSnapshot } from "../domain/order";
import { OrderEvent, type OrderEventType } from "../domain/order-event";
import { OrderItem } from "../domain/order-item";
import { AddressSnapshot } from "../domain/value-objects/address-snapshot";
import { OrderNumber } from "../domain/value-objects/order-number";
import { ProductSnapshot } from "../domain/value-objects/product-snapshot";

/** Row shapes (structural — matches the Prisma payloads without importing Prisma types). */
export interface OrderRow {
  readonly id: string;
  readonly orderNumber: string;
  readonly customerRef: string;
  readonly currency: string;
  readonly checkoutRef: string | null;
  readonly paymentRef: string | null;
  readonly fulfillmentRef: string | null;
  readonly billingAddress: unknown;
  readonly totals: unknown;
  readonly version: number;
}
export interface OrderItemRow {
  readonly id: string;
  readonly productRef: string;
  readonly name: string;
  readonly unitPriceAmountMinor: number;
  readonly quantity: number;
}
export interface OrderEventRow {
  readonly id: string;
  readonly type: string;
  readonly occurredAt: Date;
}
export interface OrderAddressRow {
  readonly line1: string;
  readonly city: string;
  readonly postalCode: string;
  readonly country: string;
}

/** Unwraps a VO `Result`; a failure here means the row violates a domain invariant (corrupt data). */
function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) {
    throw new UnexpectedError(`Corrupt orders row: invalid ${what} (${result.error.message})`);
  }
  return result.value;
}

/**
 * Persistence ↔ aggregate mapping for {@link Order}. Mapping only — no I/O, no transactions
 * (repository owns load/save). Status is never mapped: it derives from the history rows.
 */
export class OrderMapper {
  static toDomain(
    row: OrderRow,
    items: readonly OrderItemRow[],
    events: readonly OrderEventRow[],
    address: OrderAddressRow,
  ): Order {
    const orderItems = items.map((item) =>
      OrderItem.create(
        UniqueEntityId.from(item.id),
        must(
          ProductSnapshot.create(
            item.productRef,
            item.name,
            must(Money.create(item.unitPriceAmountMinor, row.currency), "item unit price"),
          ),
          "product snapshot",
        ),
        item.quantity,
      ),
    );
    const history = events.map((event) =>
      OrderEvent.create(
        UniqueEntityId.from(event.id),
        event.type as OrderEventType,
        event.occurredAt,
      ),
    );
    const billing = OrderMapper.readAddress(row.billingAddress);
    const totals = OrderMapper.readTotals(row.totals);
    return Order.reconstitute(
      UniqueEntityId.from(row.id),
      must(OrderNumber.create(row.orderNumber), "order number"),
      row.customerRef,
      row.currency,
      orderItems,
      must(
        AddressSnapshot.create(address.line1, address.city, address.postalCode, address.country),
        "shipping address",
      ),
      history,
      row.version,
      {
        ...(billing
          ? {
              billingAddress: must(
                AddressSnapshot.create(
                  billing.line1,
                  billing.city,
                  billing.postalCode,
                  billing.country,
                ),
                "billing address",
              ),
            }
          : {}),
        ...(row.checkoutRef !== null ? { checkoutRef: row.checkoutRef } : {}),
        ...(totals ? { totals } : {}),
        ...(row.paymentRef !== null ? { paymentRef: row.paymentRef } : {}),
        ...(row.fulfillmentRef !== null ? { fulfillmentRef: row.fulfillmentRef } : {}),
      },
    );
  }

  private static readAddress(
    value: unknown,
  ): { line1: string; city: string; postalCode: string; country: string } | null {
    if (value === null || typeof value !== "object" || !("line1" in value)) return null;
    return value as { line1: string; city: string; postalCode: string; country: string };
  }

  private static readTotals(value: unknown): OrderTotalsSnapshot | null {
    if (value === null || typeof value !== "object" || !("grandTotalMinor" in value)) return null;
    return value as OrderTotalsSnapshot;
  }

  static toOrderRow(order: Order, tenantId: string) {
    const b = order.billingAddress;
    const t = order.totals;
    return {
      id: order.id.toString(),
      tenantId,
      orderNumber: order.orderNumber.value,
      customerRef: order.customerRef,
      currency: order.currency,
      checkoutRef: order.checkoutRef,
      paymentRef: order.paymentRef,
      fulfillmentRef: order.fulfillmentRef,
      billingAddress:
        b === null
          ? {}
          : { line1: b.line1, city: b.city, postalCode: b.postalCode, country: b.country },
      totals:
        t === null
          ? {}
          : {
              subtotalMinor: t.subtotalMinor,
              taxMinor: t.taxMinor,
              shippingMinor: t.shippingMinor,
              discountMinor: t.discountMinor,
              grandTotalMinor: t.grandTotalMinor,
            },
      version: 1, // first persisted version; reconstitution reads it back
    };
  }

  /** Mutable state written on the optimistic-locking update path (payment/fulfillment refs). */
  static toOrderUpdate(order: Order) {
    return { paymentRef: order.paymentRef, fulfillmentRef: order.fulfillmentRef };
  }

  static toItemRows(order: Order, tenantId: string) {
    return order.items.map((item) => ({
      id: item.id.toString(),
      tenantId,
      orderId: order.id.toString(),
      productRef: item.snapshot.productId,
      name: item.snapshot.name,
      unitPriceAmountMinor: item.snapshot.unitPrice.amountMinor,
      quantity: item.quantity,
    }));
  }

  /** All history rows; insertion uses `skipDuplicates`, so already-persisted entries are no-ops. */
  static toEventRows(order: Order, tenantId: string) {
    return order.history.map((event) => ({
      id: event.id.toString(),
      tenantId,
      orderId: order.id.toString(),
      type: event.type,
      occurredAt: event.occurredAt,
    }));
  }

  static toAddressRow(order: Order, tenantId: string) {
    return {
      orderId: order.id.toString(),
      tenantId,
      line1: order.shippingAddress.line1,
      city: order.shippingAddress.city,
      postalCode: order.shippingAddress.postalCode,
      country: order.shippingAddress.country,
    };
  }
}
