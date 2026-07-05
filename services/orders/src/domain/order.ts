import {
  AggregateRoot,
  BusinessRuleError,
  isValidCurrencyCode,
  Money,
  UniqueEntityId,
} from "@platform/domain";
import { OrderPaid } from "./events/order-paid.event";
import { OrderPlaced } from "./events/order-placed.event";
import { OrderRefunded } from "./events/order-refunded.event";
import { OrderEvent, type OrderEventType } from "./order-event";
import type { OrderItem } from "./order-item";
import type { RefundPolicy } from "./refund-policy";
import type { AddressSnapshot } from "./value-objects/address-snapshot";
import type { OrderNumber } from "./value-objects/order-number";

export type OrderStatus = OrderEventType;

interface OrderProps {
  readonly orderNumber: OrderNumber;
  readonly customerRef: string;
  readonly currency: string;
  readonly items: readonly OrderItem[];
  readonly shippingAddress: AddressSnapshot;
  readonly history: OrderEvent[];
}

/**
 * A placed order. Status is **derived** from an append-only history (`placed` → `paid` →
 * `refunded`); each transition appends an `OrderEvent` and raises the matching integration event.
 * Line products are immutable snapshots — no live Catalog/Pricing reference.
 */
export class Order extends AggregateRoot<OrderProps> {
  static place(
    id: UniqueEntityId,
    orderNumber: OrderNumber,
    customerRef: string,
    currency: string,
    items: readonly OrderItem[],
    shippingAddress: AddressSnapshot,
    eventId: string,
    occurredAt: Date,
  ): Order {
    if (items.length === 0) {
      throw new BusinessRuleError("An order needs at least one item");
    }
    if (!isValidCurrencyCode(currency)) {
      throw new BusinessRuleError(`Invalid order currency "${currency}"`);
    }
    const order = new Order(
      { orderNumber, customerRef, currency, items, shippingAddress, history: [] },
      id,
    );
    order.record("placed", eventId, occurredAt);
    order.addDomainEvent(
      new OrderPlaced(
        { eventId, aggregateId: order.id, occurredAt },
        {
          orderNumber: orderNumber.value,
          customerRef,
          currency,
          totalAmountMinor: order.totalAmount().amountMinor,
          lineCount: items.length,
        },
      ),
    );
    return order;
  }

  /**
   * Rebuilds a persisted order exactly as stored — raises NO domain events (rehydration is not a
   * state change) and carries the persisted `version` for optimistic locking (ADR-0003, G-12).
   * `history` must be the full append-only event log in occurrence order (status derives from it).
   */
  static reconstitute(
    id: UniqueEntityId,
    orderNumber: OrderNumber,
    customerRef: string,
    currency: string,
    items: readonly OrderItem[],
    shippingAddress: AddressSnapshot,
    history: readonly OrderEvent[],
    version: number,
  ): Order {
    if (history.length === 0) {
      throw new BusinessRuleError("A persisted order must have at least one history entry");
    }
    return new Order(
      { orderNumber, customerRef, currency, items, shippingAddress, history: [...history] },
      id,
      version,
    );
  }

  markPaid(paymentRef: string, eventId: string, occurredAt: Date): void {
    if (this.status !== "placed") {
      throw new BusinessRuleError(`Order cannot be paid from status "${this.status}"`);
    }
    this.record("paid", eventId, occurredAt);
    this.addDomainEvent(
      new OrderPaid(
        { eventId, aggregateId: this.id, occurredAt },
        {
          orderNumber: this.props.orderNumber.value,
          customerRef: this.props.customerRef,
          paymentRef,
          currency: this.props.currency,
          totalAmountMinor: this.totalAmount().amountMinor,
        },
      ),
    );
  }

  refund(policy: RefundPolicy, eventId: string, occurredAt: Date): void {
    if (!policy.canRefund(this.status)) {
      throw new BusinessRuleError(`Order is not refundable from status "${this.status}"`);
    }
    this.record("refunded", eventId, occurredAt);
    this.addDomainEvent(
      new OrderRefunded(
        { eventId, aggregateId: this.id, occurredAt },
        {
          orderNumber: this.props.orderNumber.value,
          customerRef: this.props.customerRef,
          currency: this.props.currency,
          totalAmountMinor: this.totalAmount().amountMinor,
        },
      ),
    );
  }

  totalAmount(): Money {
    return this.props.items.reduce(
      (acc, item) => acc.plus(item.lineTotal),
      Money.zero(this.props.currency),
    );
  }

  get status(): OrderStatus {
    const latest = this.props.history[this.props.history.length - 1];
    if (latest === undefined) {
      throw new BusinessRuleError("Order has no history");
    }
    return latest.type;
  }

  get orderNumber(): OrderNumber {
    return this.props.orderNumber;
  }

  get customerRef(): string {
    return this.props.customerRef;
  }

  get currency(): string {
    return this.props.currency;
  }

  get items(): readonly OrderItem[] {
    return this.props.items;
  }

  get shippingAddress(): AddressSnapshot {
    return this.props.shippingAddress;
  }

  /** The full append-only lifecycle history (persisted verbatim; status derives from its tail). */
  get history(): readonly OrderEvent[] {
    return this.props.history;
  }

  private record(type: OrderEventType, eventId: string, occurredAt: Date): void {
    this.props.history.push(OrderEvent.create(UniqueEntityId.from(eventId), type, occurredAt));
  }
}
