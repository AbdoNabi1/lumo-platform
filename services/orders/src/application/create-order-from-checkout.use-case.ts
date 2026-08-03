import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, Money, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, ValidationError } from "@platform/utils";
import { Order, type NewOrderFromCheckout } from "../domain/order";
import type { OrderRepository } from "../domain/order-repository";
import { OrderItem } from "../domain/order-item";
import { AddressSnapshot } from "../domain/value-objects/address-snapshot";
import { OrderNumber } from "../domain/value-objects/order-number";
import { ProductSnapshot } from "../domain/value-objects/product-snapshot";
import type { NotificationPort } from "./ports";

export interface CheckoutAddressInput {
  readonly line1: string;
  readonly city: string;
  readonly postalCode: string;
  readonly country: string;
}
export interface CheckoutTotalsInput {
  readonly subtotalMinor: number;
  readonly taxMinor: number;
  readonly shippingMinor: number;
  readonly discountMinor: number;
  readonly grandTotalMinor: number;
}

/** The purchase snapshot assembled by Checkout (Checkout owns this; Orders only copies it). */
export interface CreateOrderFromCheckoutInput {
  readonly checkoutRef: string;
  readonly customerRef: string;
  readonly currency: string;
  readonly items: readonly {
    productRef: string;
    name: string;
    unitPriceMinor: number;
    quantity: number;
  }[];
  readonly shippingAddress: CheckoutAddressInput;
  readonly billingAddress?: CheckoutAddressInput;
  readonly totals?: CheckoutTotalsInput;
}

export interface CreateOrderFromCheckoutOutput {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly grandTotalMinor: number;
}

export interface CreateOrderFromCheckoutDeps {
  readonly orders: OrderRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly notifications: NotificationPort;
}

/**
 * Creates an Order from the Checkout purchase snapshot (Checkout is the source of truth for assembly).
 * Orders copies the item/address/totals snapshots verbatim — it recomputes no price/tax/shipping — and
 * opens the lifecycle at `created`, then asks Notifications to acknowledge (reference only).
 */
export class CreateOrderFromCheckout implements UseCase<
  CreateOrderFromCheckoutInput,
  CreateOrderFromCheckoutOutput,
  DomainError
> {
  private readonly deps: CreateOrderFromCheckoutDeps;
  constructor(deps: CreateOrderFromCheckoutDeps) {
    this.deps = deps;
  }

  async execute(
    input: CreateOrderFromCheckoutInput,
  ): Promise<Result<CreateOrderFromCheckoutOutput, DomainError>> {
    if (input.items.length === 0) {
      return err(
        new ValidationError("Invalid order", [
          { field: "items", message: "at least one is required" },
        ]),
      );
    }
    const items: OrderItem[] = [];
    for (const raw of input.items) {
      if (!Number.isInteger(raw.quantity) || raw.quantity < 1) {
        return err(
          new ValidationError("Invalid quantity", [
            { field: "quantity", message: "must be a positive integer" },
          ]),
        );
      }
      const unitPrice = Money.create(raw.unitPriceMinor, input.currency);
      if (!unitPrice.ok) return err(unitPrice.error);
      const snapshot = ProductSnapshot.create(raw.productRef, raw.name, unitPrice.value);
      if (!snapshot.ok) return err(snapshot.error);
      items.push(
        OrderItem.create(
          UniqueEntityId.from(this.deps.idGenerator.generate()),
          snapshot.value,
          raw.quantity,
        ),
      );
    }

    const shippingAddress = AddressSnapshot.create(
      input.shippingAddress.line1,
      input.shippingAddress.city,
      input.shippingAddress.postalCode,
      input.shippingAddress.country,
    );
    if (!shippingAddress.ok) return err(shippingAddress.error);

    let billingAddress: AddressSnapshot | undefined;
    if (input.billingAddress !== undefined) {
      const b = AddressSnapshot.create(
        input.billingAddress.line1,
        input.billingAddress.city,
        input.billingAddress.postalCode,
        input.billingAddress.country,
      );
      if (!b.ok) return err(b.error);
      billingAddress = b.value;
    }

    const orderNumber = OrderNumber.create(`ORD-${this.deps.idGenerator.generate()}`);
    if (!orderNumber.ok) return err(orderNumber.error);

    const params: NewOrderFromCheckout = {
      customerRef: input.customerRef,
      currency: input.currency,
      items,
      shippingAddress: shippingAddress.value,
      ...(billingAddress ? { billingAddress } : {}),
      checkoutRef: input.checkoutRef,
      ...(input.totals ? { totals: input.totals } : {}),
    };

    const result = await this.deps.unitOfWork.run<
      Result<CreateOrderFromCheckoutOutput, DomainError>
    >(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let order: Order;
      try {
        order = Order.createFromCheckout(
          id,
          orderNumber.value,
          params,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.orders.save(order, tx);
      return ok({
        orderId: id.toString(),
        orderNumber: orderNumber.value.value,
        grandTotalMinor: order.grandTotalMinor(),
      });
    });

    if (result.ok) {
      await this.deps.notifications.notify({
        orderRef: result.value.orderId,
        customerRef: input.customerRef,
        event: "created",
      });
    }
    return result;
  }
}
