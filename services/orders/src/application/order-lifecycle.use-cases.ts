import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { Order } from "../domain/order";
import type { OrderEventType } from "../domain/order-event";
import type { OrderRepository } from "../domain/order-repository";
import type { InventoryPort, NotificationPort, PaymentPort, ShippingPort } from "./ports";

export interface OrderStatusOutput {
  readonly orderId: string;
  readonly status: string;
}

/** Best-effort lifecycle notification — never blocks or fails the transition's own result. */
async function notifyBestEffort(
  notifications: NotificationPort | undefined,
  order: Order,
): Promise<void> {
  if (notifications === undefined) return;
  try {
    await notifications.notify(order.customerRef, order.orderNumber.value, order.status);
  } catch {
    // Best-effort: a notification failure never fails the order's own transition.
  }
}

export interface AdvanceOrderInput {
  readonly orderId: string;
  readonly toStatus: OrderEventType;
}

export interface AdvanceOrderDeps {
  readonly orders: OrderRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly notifications?: NotificationPort;
}

/** Generic validated transition — moves an order to any status its current status's transition table allows. */
export class AdvanceOrder implements UseCase<AdvanceOrderInput, OrderStatusOutput, DomainError> {
  private readonly deps: AdvanceOrderDeps;

  constructor(deps: AdvanceOrderDeps) {
    this.deps = deps;
  }

  async execute(input: AdvanceOrderInput): Promise<Result<OrderStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<OrderStatusOutput, DomainError>>(async (tx) => {
      const order = await this.deps.orders.findById(input.orderId, tx);
      if (order === null) {
        return err(new NotFoundError("Order not found"));
      }

      try {
        order.transition(input.toStatus, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.orders.save(order, tx);
      await notifyBestEffort(this.deps.notifications, order);
      return ok({ orderId: order.id.toString(), status: order.status });
    });
  }
}

export interface OrderIdInput {
  readonly orderId: string;
}

export interface RequestPaymentCaptureDeps {
  readonly orders: OrderRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly paymentPort: PaymentPort;
  readonly notifications?: NotificationPort;
}

/** Requests payment capture via `PaymentPort` — Orders never captures payment itself, only records the returned ref. */
export class RequestPaymentCapture implements UseCase<
  OrderIdInput,
  OrderStatusOutput,
  DomainError
> {
  private readonly deps: RequestPaymentCaptureDeps;

  constructor(deps: RequestPaymentCaptureDeps) {
    this.deps = deps;
  }

  async execute(input: OrderIdInput): Promise<Result<OrderStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<OrderStatusOutput, DomainError>>(async (tx) => {
      const order = await this.deps.orders.findById(input.orderId, tx);
      if (order === null) {
        return err(new NotFoundError("Order not found"));
      }

      const capture = await this.deps.paymentPort.requestCapture(
        order.id.toString(),
        order.totalAmount().amountMinor,
        order.currency,
      );

      try {
        order.requestPayment(
          capture.paymentRef,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.orders.save(order, tx);
      await notifyBestEffort(this.deps.notifications, order);
      return ok({ orderId: order.id.toString(), status: order.status });
    });
  }
}

export interface RequestFulfillmentDeps {
  readonly orders: OrderRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly inventoryPort: InventoryPort;
  readonly shippingPort: ShippingPort;
  readonly notifications?: NotificationPort;
}

/** Requests fulfillment via `InventoryPort` (reservation) + `ShippingPort` (shipment) — Orders never moves stock itself. */
export class RequestFulfillment implements UseCase<OrderIdInput, OrderStatusOutput, DomainError> {
  private readonly deps: RequestFulfillmentDeps;

  constructor(deps: RequestFulfillmentDeps) {
    this.deps = deps;
  }

  async execute(input: OrderIdInput): Promise<Result<OrderStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<OrderStatusOutput, DomainError>>(async (tx) => {
      const order = await this.deps.orders.findById(input.orderId, tx);
      if (order === null) {
        return err(new NotFoundError("Order not found"));
      }

      const reservation = await this.deps.inventoryPort.requestReservation(order.id.toString());
      const shipment = await this.deps.shippingPort.requestShipment(order.id.toString());

      try {
        order.requestFulfillment(
          `${reservation.reservationRef}|${shipment.shipmentRef}`,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.orders.save(order, tx);
      await notifyBestEffort(this.deps.notifications, order);
      return ok({ orderId: order.id.toString(), status: order.status });
    });
  }
}
