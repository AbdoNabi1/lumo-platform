import type { UseCase } from "@platform/application";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { CheckoutSession } from "../domain/checkout-session";
import type { CheckoutSessionRepository } from "../domain/checkout-session-repository";
import {
  CheckoutAddress,
  type CheckoutAddressProps,
} from "../domain/value-objects/checkout-address";
import { PaymentSelection, ShippingSelection } from "../domain/value-objects/selections";

export interface CheckoutDetailsDeps {
  readonly sessions: CheckoutSessionRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
}

export interface CheckoutSessionOutput {
  readonly checkoutSessionId: string;
}

/** Loads the session, runs `mutate`, and saves — shared by the detail-editing use cases. */
async function withSession(
  deps: CheckoutDetailsDeps,
  checkoutSessionId: string,
  mutate: (session: CheckoutSession) => void,
): Promise<Result<CheckoutSessionOutput, DomainError>> {
  return deps.unitOfWork.run<Result<CheckoutSessionOutput, DomainError>>(async (tx) => {
    const session = await deps.sessions.findById(checkoutSessionId, tx);
    if (session === null) return err(new NotFoundError("Checkout session not found"));
    try {
      mutate(session);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.sessions.save(session, tx);
    return ok({ checkoutSessionId: session.id.toString() });
  });
}

export interface SetAddressInput {
  readonly checkoutSessionId: string;
  readonly address: CheckoutAddressProps;
}

/** Sets the billing address snapshot. */
export class SetBillingAddress implements UseCase<
  SetAddressInput,
  CheckoutSessionOutput,
  DomainError
> {
  constructor(private readonly deps: CheckoutDetailsDeps) {}
  async execute(input: SetAddressInput): Promise<Result<CheckoutSessionOutput, DomainError>> {
    const address = CheckoutAddress.create(input.address);
    if (!address.ok) return err(address.error);
    return withSession(this.deps, input.checkoutSessionId, (s) =>
      s.setBillingAddress(address.value),
    );
  }
}

/** Sets the shipping address snapshot. */
export class SetShippingAddress implements UseCase<
  SetAddressInput,
  CheckoutSessionOutput,
  DomainError
> {
  constructor(private readonly deps: CheckoutDetailsDeps) {}
  async execute(input: SetAddressInput): Promise<Result<CheckoutSessionOutput, DomainError>> {
    const address = CheckoutAddress.create(input.address);
    if (!address.ok) return err(address.error);
    return withSession(this.deps, input.checkoutSessionId, (s) =>
      s.setShippingAddress(address.value),
    );
  }
}

export interface SelectShippingInput {
  readonly checkoutSessionId: string;
  readonly method: string;
  readonly amountMinor: number;
}

/** Records the chosen shipping method + its rate snapshot (rate comes from Shipping). */
export class SelectShipping implements UseCase<
  SelectShippingInput,
  CheckoutSessionOutput,
  DomainError
> {
  constructor(private readonly deps: CheckoutDetailsDeps) {}
  async execute(input: SelectShippingInput): Promise<Result<CheckoutSessionOutput, DomainError>> {
    const selection = ShippingSelection.create(input.method, input.amountMinor);
    if (!selection.ok) return err(selection.error);
    return withSession(this.deps, input.checkoutSessionId, (s) =>
      s.selectShipping(selection.value),
    );
  }
}

export interface SelectPaymentInput {
  readonly checkoutSessionId: string;
  readonly method: string;
}

/** Records the chosen payment method reference (Payments owns the transaction). */
export class SelectPayment implements UseCase<
  SelectPaymentInput,
  CheckoutSessionOutput,
  DomainError
> {
  constructor(private readonly deps: CheckoutDetailsDeps) {}
  async execute(input: SelectPaymentInput): Promise<Result<CheckoutSessionOutput, DomainError>> {
    const selection = PaymentSelection.create(input.method);
    if (!selection.ok) return err(selection.error);
    return withSession(this.deps, input.checkoutSessionId, (s) => s.selectPayment(selection.value));
  }
}
