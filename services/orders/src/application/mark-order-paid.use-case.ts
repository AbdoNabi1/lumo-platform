import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { Guard, isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { OrderRepository } from "../domain/order-repository";

export interface MarkOrderPaidInput {
  readonly orderId: string;
  readonly paymentRef: string;
}

export interface MarkOrderPaidOutput {
  readonly orderId: string;
  readonly status: string;
}

export interface MarkOrderPaidDeps {
  readonly orders: OrderRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Marks an order paid (e.g. on `payment.captured`), emitting `order.paid`. */
export class MarkOrderPaid implements UseCase<
  MarkOrderPaidInput,
  MarkOrderPaidOutput,
  DomainError
> {
  private readonly deps: MarkOrderPaidDeps;

  constructor(deps: MarkOrderPaidDeps) {
    this.deps = deps;
  }

  async execute(input: MarkOrderPaidInput): Promise<Result<MarkOrderPaidOutput, DomainError>> {
    const paymentRef = Guard.againstEmpty(input.paymentRef, "paymentRef");
    if (!paymentRef.ok) return err(paymentRef.error);

    return this.deps.unitOfWork.run<Result<MarkOrderPaidOutput, DomainError>>(async (tx) => {
      const order = await this.deps.orders.findById(input.orderId, tx);
      if (order === null) {
        return err(new NotFoundError("Order not found"));
      }

      try {
        order.markPaid(input.paymentRef, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.orders.save(order, tx);
      return ok({ orderId: order.id.toString(), status: order.status });
    });
  }
}
