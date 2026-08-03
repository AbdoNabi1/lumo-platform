import type { UseCase } from "@platform/application";
import type { IdGenerator } from "@platform/contracts";
import { isDomainError, Money, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, ValidationError } from "@platform/utils";
import { CheckoutSession } from "../domain/checkout-session";
import type { CheckoutSessionRepository } from "../domain/checkout-session-repository";
import { CheckoutItem } from "../domain/value-objects/checkout-item";

export interface StartCheckoutItemInput {
  readonly productRef: string;
  readonly quantity: number;
  readonly unitPriceMinor: number;
  readonly inventoryAvailable?: number;
}

export interface StartCheckoutInput {
  readonly cartRef: string;
  /** Provide `customerRef` (customer checkout) OR `sessionRef` (guest checkout). */
  readonly customerRef?: string;
  readonly sessionRef?: string;
  readonly currency: string;
  /** The cart's line snapshots, copied into the checkout (from Cart — Checkout never reads Cart). */
  readonly items?: readonly StartCheckoutItemInput[];
}

export interface StartCheckoutOutput {
  readonly checkoutSessionId: string;
}

export interface StartCheckoutDeps {
  readonly sessions: CheckoutSessionRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
}

/** Opens a checkout session for a cart (customer or guest), copying the cart's line snapshots. */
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
    if (input.cartRef.trim().length === 0) {
      return err(
        new ValidationError("Invalid checkout", [{ field: "cartRef", message: "required" }]),
      );
    }
    const hasCustomer = input.customerRef !== undefined && input.customerRef.trim().length > 0;
    const hasSession = input.sessionRef !== undefined && input.sessionRef.trim().length > 0;
    if (!hasCustomer && !hasSession) {
      return err(
        new ValidationError("Invalid checkout", [
          { field: "owner", message: "provide a customerRef (customer) or sessionRef (guest)" },
        ]),
      );
    }
    const currency = Money.create(0, input.currency);
    if (!currency.ok) return err(currency.error);

    const items: CheckoutItem[] = [];
    for (const raw of input.items ?? []) {
      const item = CheckoutItem.create({
        productRef: raw.productRef,
        quantity: raw.quantity,
        unitPriceMinor: raw.unitPriceMinor,
        ...(raw.inventoryAvailable !== undefined
          ? { inventoryAvailable: raw.inventoryAvailable }
          : {}),
      });
      if (!item.ok) return err(item.error);
      items.push(item.value);
    }

    return this.deps.unitOfWork.run<Result<StartCheckoutOutput, DomainError>>(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let session: CheckoutSession;
      try {
        session = CheckoutSession.start(
          id,
          {
            cartRef: input.cartRef,
            ...(hasCustomer ? { customerRef: input.customerRef } : {}),
            ...(hasSession ? { sessionRef: input.sessionRef } : {}),
            currency: input.currency,
          },
          items,
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.sessions.save(session, tx);
      return ok({ checkoutSessionId: id.toString() });
    });
  }
}
