import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { OrderDraft, PaymentIntentRequest } from "../domain/checkout-session";
import type { CheckoutSessionRepository } from "../domain/checkout-session-repository";

export interface CheckoutSessionRef {
  readonly checkoutSessionId: string;
}
export interface CheckoutSessionOutput {
  readonly checkoutSessionId: string;
  readonly state: string;
}

interface LifecycleDeps {
  readonly sessions: CheckoutSessionRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Locks the session while payment is in flight (requires assembled totals). Emits `checkout.locked`. */
export class LockCheckout implements UseCase<
  CheckoutSessionRef,
  CheckoutSessionOutput,
  DomainError
> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: CheckoutSessionRef): Promise<Result<CheckoutSessionOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<CheckoutSessionOutput, DomainError>>(async (tx) => {
      const session = await this.deps.sessions.findById(input.checkoutSessionId, tx);
      if (session === null) return err(new NotFoundError("Checkout session not found"));
      try {
        session.lock(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.sessions.save(session, tx);
      return ok({ checkoutSessionId: session.id.toString(), state: session.state.value });
    });
  }
}

/** Expires the session (TTL breach). Emits `checkout.expired`. */
export class ExpireCheckout implements UseCase<
  CheckoutSessionRef,
  CheckoutSessionOutput,
  DomainError
> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: CheckoutSessionRef): Promise<Result<CheckoutSessionOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<CheckoutSessionOutput, DomainError>>(async (tx) => {
      const session = await this.deps.sessions.findById(input.checkoutSessionId, tx);
      if (session === null) return err(new NotFoundError("Checkout session not found"));
      try {
        session.expire(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.sessions.save(session, tx);
      return ok({ checkoutSessionId: session.id.toString(), state: session.state.value });
    });
  }
}

interface ReadDeps {
  readonly sessions: CheckoutSessionRepository;
}

/**
 * Assembles the order draft snapshot for Orders. Read-only — Checkout NEVER creates the order; Orders
 * consumes this draft. Fails if addresses/totals are not yet assembled.
 */
export class GenerateOrderDraft implements UseCase<CheckoutSessionRef, OrderDraft, DomainError> {
  constructor(private readonly deps: ReadDeps) {}
  async execute(input: CheckoutSessionRef): Promise<Result<OrderDraft, DomainError>> {
    const session = await this.deps.sessions.findById(input.checkoutSessionId);
    if (session === null) return err(new NotFoundError("Checkout session not found"));
    try {
      return ok(session.generateOrderDraft());
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
  }
}

/**
 * Assembles the payment-intent request for Payments. Read-only — Checkout NEVER captures payment;
 * Payments creates + captures the intent. Fails if a payment method / totals are not yet set.
 */
export class GeneratePaymentIntentRequest implements UseCase<
  CheckoutSessionRef,
  PaymentIntentRequest,
  DomainError
> {
  constructor(private readonly deps: ReadDeps) {}
  async execute(input: CheckoutSessionRef): Promise<Result<PaymentIntentRequest, DomainError>> {
    const session = await this.deps.sessions.findById(input.checkoutSessionId);
    if (session === null) return err(new NotFoundError("Checkout session not found"));
    try {
      return ok(session.generatePaymentIntentRequest());
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
  }
}
