import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { Guard, isDomainError, Money, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError, ValidationError } from "@platform/utils";
import { PaymentIntent } from "../domain/payment-intent";
import type { PaymentIntentRepository } from "../domain/payment-intent-repository";
import { PaymentMethod, PspReference } from "../domain/value-objects/payment-references";
import type { PaymentStatusValue } from "../domain/value-objects/payment-status";
import type { FinancePort, NotificationPort, OrdersPort, PaymentProvider } from "./ports";

export interface PaymentIntentStatusOutput {
  readonly paymentIntentId: string;
  readonly status: string;
}

export interface CreatePaymentIntentLifecycleInput {
  readonly orderRef: string;
  readonly amountMinor: number;
  readonly currency: string;
}

export interface CreatePaymentIntentLifecycleOutput extends PaymentIntentStatusOutput {
  readonly providerIntentId: string;
  readonly clientHandle?: string;
}

export interface PaymentLifecycleDeps {
  readonly intents: PaymentIntentRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly paymentProvider: PaymentProvider;
  readonly ordersPort?: OrdersPort;
  readonly financePort?: FinancePort;
  readonly notifications?: NotificationPort;
}

async function notifyBestEffort(deps: PaymentLifecycleDeps, intent: PaymentIntent): Promise<void> {
  try {
    await deps.ordersPort?.reportPaymentOutcome(intent.orderRef, intent.status.value);
    await deps.notifications?.notify(intent.orderRef, intent.status.value);
  } catch {
    // Best-effort: a reference-only notification failure never fails the intent's own transition.
  }
}

/** Creates the domain intent and the PSP-side intent (`PaymentProvider.createIntent`). */
export class CreatePaymentIntentLifecycle implements UseCase<
  CreatePaymentIntentLifecycleInput,
  CreatePaymentIntentLifecycleOutput,
  DomainError
> {
  private readonly deps: PaymentLifecycleDeps;

  constructor(deps: PaymentLifecycleDeps) {
    this.deps = deps;
  }

  async execute(
    input: CreatePaymentIntentLifecycleInput,
  ): Promise<Result<CreatePaymentIntentLifecycleOutput, DomainError>> {
    const orderRef = Guard.againstEmpty(input.orderRef, "orderRef");
    if (!orderRef.ok) return err(orderRef.error);
    const amount = Money.create(input.amountMinor, input.currency);
    if (!amount.ok) return err(amount.error);

    return this.deps.unitOfWork.run<Result<CreatePaymentIntentLifecycleOutput, DomainError>>(
      async (tx) => {
        const id = UniqueEntityId.from(this.deps.idGenerator.generate());
        const intent = PaymentIntent.createIntent(id, input.orderRef, amount.value);

        const providerIntent = await this.deps.paymentProvider.createIntent({
          tenantId: "default",
          orderRef: input.orderRef,
          amountMinor: input.amountMinor,
          currency: input.currency,
          idempotencyKey: `${id.toString()}:create`,
        });

        await this.deps.intents.save(intent, tx);
        return ok({
          paymentIntentId: id.toString(),
          status: intent.status.value,
          providerIntentId: providerIntent.providerIntentId,
          clientHandle: providerIntent.clientHandle,
        });
      },
    );
  }
}

export interface PaymentIntentIdInput {
  readonly paymentIntentId: string;
}

export interface AdvancePaymentInput extends PaymentIntentIdInput {
  readonly toStatus: PaymentStatusValue;
}

/** Generic validated transition — moves a payment intent to any status its current status's transition table allows. */
export class AdvancePayment implements UseCase<
  AdvancePaymentInput,
  PaymentIntentStatusOutput,
  DomainError
> {
  private readonly deps: PaymentLifecycleDeps;

  constructor(deps: PaymentLifecycleDeps) {
    this.deps = deps;
  }

  async execute(
    input: AdvancePaymentInput,
  ): Promise<Result<PaymentIntentStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<PaymentIntentStatusOutput, DomainError>>(async (tx) => {
      const intent = await this.deps.intents.findById(input.paymentIntentId, tx);
      if (intent === null) {
        return err(new NotFoundError("Payment intent not found"));
      }

      try {
        intent.transition(input.toStatus, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.intents.save(intent, tx);
      await notifyBestEffort(this.deps, intent);
      return ok({ paymentIntentId: intent.id.toString(), status: intent.status.value });
    });
  }
}

export interface AuthorizePaymentInput extends PaymentIntentIdInput {
  readonly pspReference: string;
  readonly paymentMethodToken: string;
  readonly paymentMethodBrand?: string;
  readonly authorizedAmountMinor: number;
}

/** Records the PSP's authorization (reference + tokenized method), transitioning to `authorized`. */
export class AuthorizePayment implements UseCase<
  AuthorizePaymentInput,
  PaymentIntentStatusOutput,
  DomainError
> {
  private readonly deps: PaymentLifecycleDeps;

  constructor(deps: PaymentLifecycleDeps) {
    this.deps = deps;
  }

  async execute(
    input: AuthorizePaymentInput,
  ): Promise<Result<PaymentIntentStatusOutput, DomainError>> {
    const pspReference = PspReference.create(input.pspReference);
    if (!pspReference.ok) return err(pspReference.error);
    const paymentMethod = PaymentMethod.create(input.paymentMethodToken, input.paymentMethodBrand);
    if (!paymentMethod.ok) return err(paymentMethod.error);

    return this.deps.unitOfWork.run<Result<PaymentIntentStatusOutput, DomainError>>(async (tx) => {
      const intent = await this.deps.intents.findById(input.paymentIntentId, tx);
      if (intent === null) {
        return err(new NotFoundError("Payment intent not found"));
      }

      try {
        intent.authorize(
          pspReference.value,
          paymentMethod.value,
          input.authorizedAmountMinor,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.intents.save(intent, tx);
      return ok({ paymentIntentId: intent.id.toString(), status: intent.status.value });
    });
  }
}

/** Requests capture from the PSP (`PaymentProvider.capture`), then transitions to `captured` — Payments never captures locally. */
export class CapturePaymentLifecycle implements UseCase<
  PaymentIntentIdInput,
  PaymentIntentStatusOutput,
  DomainError
> {
  private readonly deps: PaymentLifecycleDeps;

  constructor(deps: PaymentLifecycleDeps) {
    this.deps = deps;
  }

  async execute(
    input: PaymentIntentIdInput,
  ): Promise<Result<PaymentIntentStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<PaymentIntentStatusOutput, DomainError>>(async (tx) => {
      const intent = await this.deps.intents.findById(input.paymentIntentId, tx);
      if (intent === null) {
        return err(new NotFoundError("Payment intent not found"));
      }
      if (intent.pspReference === undefined) {
        return err(new ValidationError("Cannot capture before authorization", []));
      }

      try {
        intent.requestCapture(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.paymentProvider.capture(
        intent.pspReference.value,
        `${intent.id.toString()}:capture`,
      );

      try {
        intent.markCaptured(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.intents.save(intent, tx);
      await notifyBestEffort(this.deps, intent);
      try {
        await this.deps.financePort?.recordPaymentEvent(
          intent.orderRef,
          intent.amount.amountMinor,
          intent.amount.currency,
          "captured",
        );
      } catch {
        // Best-effort: Finance recording never fails the capture's own result.
      }
      return ok({ paymentIntentId: intent.id.toString(), status: intent.status.value });
    });
  }
}

export interface RefundPaymentLifecycleInput extends PaymentIntentIdInput {
  readonly amountMinor: number;
  readonly currency: string;
}

/** Requests a refund from the PSP (`PaymentProvider.refund`), then completes it domain-side. */
export class RefundPaymentLifecycle implements UseCase<
  RefundPaymentLifecycleInput,
  PaymentIntentStatusOutput,
  DomainError
> {
  private readonly deps: PaymentLifecycleDeps;

  constructor(deps: PaymentLifecycleDeps) {
    this.deps = deps;
  }

  async execute(
    input: RefundPaymentLifecycleInput,
  ): Promise<Result<PaymentIntentStatusOutput, DomainError>> {
    const amount = Money.create(input.amountMinor, input.currency);
    if (!amount.ok) return err(amount.error);

    return this.deps.unitOfWork.run<Result<PaymentIntentStatusOutput, DomainError>>(async (tx) => {
      const intent = await this.deps.intents.findById(input.paymentIntentId, tx);
      if (intent === null) {
        return err(new NotFoundError("Payment intent not found"));
      }

      try {
        intent.requestRefund(amount.value, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      if (intent.pspReference !== undefined) {
        await this.deps.paymentProvider.refund(
          intent.pspReference.value,
          input.amountMinor,
          `${intent.id.toString()}:refund:${this.deps.idGenerator.generate()}`,
        );
      }

      try {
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
      await notifyBestEffort(this.deps, intent);
      return ok({ paymentIntentId: intent.id.toString(), status: intent.status.value });
    });
  }
}
