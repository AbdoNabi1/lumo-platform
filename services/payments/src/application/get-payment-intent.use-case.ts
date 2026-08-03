import type { UseCase } from "@platform/application";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { PaymentIntentRepository } from "../domain/payment-intent-repository";

export interface GetPaymentIntentInput {
  readonly paymentIntentId: string;
}

export interface GetPaymentIntentOutput {
  readonly paymentIntentId: string;
  readonly orderRef: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly status: string;
}

export interface GetPaymentIntentDeps {
  readonly intents: PaymentIntentRepository;
}

/** Pure read — a payment intent's current amount/status, for a cross-context caller (e.g. a refund). */
export class GetPaymentIntent implements UseCase<
  GetPaymentIntentInput,
  GetPaymentIntentOutput,
  DomainError
> {
  constructor(private readonly deps: GetPaymentIntentDeps) {}

  async execute(
    input: GetPaymentIntentInput,
  ): Promise<Result<GetPaymentIntentOutput, DomainError>> {
    const intent = await this.deps.intents.findById(input.paymentIntentId);
    if (intent === null) return err(new NotFoundError("Payment intent not found"));
    return ok({
      paymentIntentId: intent.id.toString(),
      orderRef: intent.orderRef,
      amountMinor: intent.amount.amountMinor,
      currency: intent.amount.currency,
      status: intent.status.value,
    });
  }
}
