import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { BusinessRuleError, isDomainError, Money, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError, ValidationError } from "@platform/utils";
import { PaymentIntent } from "../domain/payment-intent";
import type { PaymentIntentRepository } from "../domain/payment-intent-repository";
import type { PaymentStatusValue } from "../domain/value-objects/payment-status";
import { PaymentMethod, PspReference } from "../domain/value-objects/payment-references";
import { PspToken } from "../domain/value-objects/psp-token";
import type { FinancePort, NotificationPort, OrdersPort, PaymentProvider } from "./ports";

export interface PaymentIntentRef {
  readonly paymentIntentId: string;
}
export interface PaymentStatusOutput {
  readonly paymentIntentId: string;
  readonly status: string;
}

export interface LifecycleDeps {
  readonly intents: PaymentIntentRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly psp: PaymentProvider;
  readonly orders: OrdersPort;
  readonly finance: FinancePort;
  readonly notifications: NotificationPort;
  /** The PSP name for this tenant (composition/config — never provider-specific logic in the domain). */
  readonly providerName: string;
}

export interface CreatePaymentIntentLifecycleInput {
  readonly orderRef: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly paymentMethod?: { readonly type: string; readonly token: string };
}
export interface CreatePaymentIntentLifecycleOutput {
  readonly paymentIntentId: string;
  readonly providerIntentId: string;
}

/** Creates a payment intent (status `created`) + a PSP intent (via the port), storing the PSP reference. */
export class CreatePaymentIntentLifecycle implements UseCase<
  CreatePaymentIntentLifecycleInput,
  CreatePaymentIntentLifecycleOutput,
  DomainError
> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(
    input: CreatePaymentIntentLifecycleInput,
  ): Promise<Result<CreatePaymentIntentLifecycleOutput, DomainError>> {
    if (input.orderRef.trim().length === 0) {
      return err(
        new ValidationError("Invalid payment", [{ field: "orderRef", message: "required" }]),
      );
    }
    const amount = Money.create(input.amountMinor, input.currency);
    if (!amount.ok) return err(amount.error);
    let method: PaymentMethod | undefined;
    if (input.paymentMethod !== undefined) {
      const m = PaymentMethod.create(input.paymentMethod.type, input.paymentMethod.token);
      if (!m.ok) return err(m.error);
      method = m.value;
    }

    const id = UniqueEntityId.from(this.deps.idGenerator.generate());
    const provider = await this.deps.psp.createIntent({
      tenantId: "", // repository/composition scopes tenant; the port receives it from the adapter
      orderRef: input.orderRef,
      amountMinor: input.amountMinor,
      currency: input.currency,
      idempotencyKey: `${id.toString()}:create`,
    });
    const pspReference = PspReference.create(this.deps.providerName, provider.providerIntentId);
    if (!pspReference.ok) return err(pspReference.error);

    return this.deps.unitOfWork.run<Result<CreatePaymentIntentLifecycleOutput, DomainError>>(
      async (tx) => {
        const intent = PaymentIntent.createIntent(
          id,
          input.orderRef,
          amount.value,
          { ...(method ? { paymentMethod: method } : {}), pspReference: pspReference.value },
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
        await this.deps.intents.save(intent, tx);
        return ok({ paymentIntentId: id.toString(), providerIntentId: provider.providerIntentId });
      },
    );
  }
}

export interface AdvancePaymentInput extends PaymentIntentRef {
  readonly to: string;
}

/** Advances a payment intent to an explicit, validated status (processing/authorized/failed/cancelled/…). */
export class AdvancePayment implements UseCase<
  AdvancePaymentInput,
  PaymentStatusOutput,
  DomainError
> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: AdvancePaymentInput): Promise<Result<PaymentStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<PaymentStatusOutput, DomainError>>(async (tx) => {
      const intent = await this.deps.intents.findById(input.paymentIntentId, tx);
      if (intent === null) return err(new NotFoundError("Payment intent not found"));
      try {
        intent.transition(
          input.to as PaymentStatusValue,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.intents.save(intent, tx);
      await this.deps.notifications.notify({
        orderRef: intent.orderRef,
        event: intent.status.value,
      });
      return ok({ paymentIntentId: intent.id.toString(), status: intent.status.value });
    });
  }
}

export interface CapturePaymentInput extends PaymentIntentRef {
  readonly capturedAmountMinor?: number;
  readonly pspToken: string;
}

/** Captures (full/partial) via the PSP port, records the charge, and reports the outcome to Orders + Finance. */
export class CapturePaymentLifecycle implements UseCase<
  CapturePaymentInput,
  PaymentStatusOutput,
  DomainError
> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: CapturePaymentInput): Promise<Result<PaymentStatusOutput, DomainError>> {
    const token = PspToken.create(input.pspToken);
    if (!token.ok) return err(token.error);

    type Captured = PaymentStatusOutput & {
      orderRef: string;
      amountMinor: number;
      currency: string;
    };
    const result = await this.deps.unitOfWork.run<Result<Captured, DomainError>>(async (tx) => {
      const intent = await this.deps.intents.findById(input.paymentIntentId, tx);
      if (intent === null) return err(new NotFoundError("Payment intent not found"));
      const capturedAmount = Money.create(
        input.capturedAmountMinor ?? intent.amount.amountMinor,
        intent.amount.currency,
      );
      if (!capturedAmount.ok) return err(capturedAmount.error);
      if (intent.pspReference === null)
        return err(new BusinessRuleError("Intent has no PSP reference to capture"));
      await this.deps.psp.capture(
        intent.pspReference.providerIntentId,
        `${intent.id.toString()}:capture`,
      );
      try {
        intent.markCaptured(
          capturedAmount.value,
          token.value,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.intents.save(intent, tx);
      return ok({
        paymentIntentId: intent.id.toString(),
        status: intent.status.value,
        orderRef: intent.orderRef,
        amountMinor: capturedAmount.value.amountMinor,
        currency: intent.amount.currency,
      });
    });
    if (result.ok) {
      await this.deps.orders.notifyPaymentOutcome({
        orderRef: result.value.orderRef,
        outcome: "captured",
        amountMinor: result.value.amountMinor,
        currency: result.value.currency,
      });
      await this.deps.finance.recordPayment({
        orderRef: result.value.orderRef,
        amountMinor: result.value.amountMinor,
        currency: result.value.currency,
        kind: "capture",
      });
      return ok({ paymentIntentId: result.value.paymentIntentId, status: result.value.status });
    }
    return result;
  }
}

export interface RefundInput extends PaymentIntentRef {
  readonly amountMinor: number;
}

/** Requests + completes a refund via the PSP port, records it, and reports it to Finance. */
export class RefundPaymentLifecycle implements UseCase<
  RefundInput,
  PaymentStatusOutput,
  DomainError
> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: RefundInput): Promise<Result<PaymentStatusOutput, DomainError>> {
    type Refunded = PaymentStatusOutput & { orderRef: string };
    const result = await this.deps.unitOfWork.run<Result<Refunded, DomainError>>(async (tx) => {
      const intent = await this.deps.intents.findById(input.paymentIntentId, tx);
      if (intent === null) return err(new NotFoundError("Payment intent not found"));
      const amount = Money.create(input.amountMinor, intent.amount.currency);
      if (!amount.ok) return err(amount.error);
      if (intent.pspReference === null)
        return err(new BusinessRuleError("Intent has no PSP reference to refund"));
      try {
        intent.requestRefund(amount.value, this.deps.idGenerator.generate(), this.deps.clock.now());
        await this.deps.psp.refund(
          intent.pspReference.providerIntentId,
          input.amountMinor,
          `${intent.id.toString()}:refund:${input.amountMinor}`,
        );
        intent.completeRefund(
          amount.value,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.intents.save(intent, tx);
      return ok({
        paymentIntentId: intent.id.toString(),
        status: intent.status.value,
        orderRef: intent.orderRef,
      });
    });
    if (result.ok) {
      await this.deps.finance.recordPayment({
        orderRef: result.value.orderRef,
        amountMinor: input.amountMinor,
        currency: "",
        kind: "refund",
      });
      return ok({ paymentIntentId: result.value.paymentIntentId, status: result.value.status });
    }
    return result;
  }
}
