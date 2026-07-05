import type { UseCase } from "@platform/application";
import type { IdGenerator } from "@platform/contracts";
import { Guard, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import { CheckoutSession } from "../domain/checkout-session";
import type { CheckoutSessionRepository } from "../domain/checkout-session-repository";

export interface StartCheckoutInput {
  readonly cartRef: string;
  readonly customerRef: string;
}

export interface StartCheckoutOutput {
  readonly checkoutSessionId: string;
}

export interface StartCheckoutDeps {
  readonly sessions: CheckoutSessionRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
}

/** Opens a checkout session for a cart. */
export class StartCheckout implements UseCase<
  StartCheckoutInput,
  StartCheckoutOutput,
  DomainError
> {
  private readonly deps: StartCheckoutDeps;

  constructor(deps: StartCheckoutDeps) {
    this.deps = deps;
  }

  async execute(input: StartCheckoutInput): Promise<Result<StartCheckoutOutput, DomainError>> {
    const cartRef = Guard.againstEmpty(input.cartRef, "cartRef");
    if (!cartRef.ok) return err(cartRef.error);
    const customerRef = Guard.againstEmpty(input.customerRef, "customerRef");
    if (!customerRef.ok) return err(customerRef.error);

    return this.deps.unitOfWork.run<Result<StartCheckoutOutput, DomainError>>(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const session = CheckoutSession.start(id, input.cartRef, input.customerRef);
      await this.deps.sessions.save(session, tx);
      return ok({ checkoutSessionId: id.toString() });
    });
  }
}
