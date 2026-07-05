import { Money, UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Order } from "../domain/order";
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
    );
  }

  static toOrderRow(order: Order, tenantId: string) {
    return {
      id: order.id.toString(),
      tenantId,
      orderNumber: order.orderNumber.value,
      customerRef: order.customerRef,
      currency: order.currency,
      version: 1, // first persisted version; reconstitution reads it back
    };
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
