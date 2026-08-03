import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { BusinessRuleError, isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { CheckoutSession } from "../domain/checkout-session";
import type { CheckoutSessionRepository } from "../domain/checkout-session-repository";
import type {
  CheckoutLineRef,
  InventoryValidationPort,
  PricingValidationPort,
  PromotionValidationPort,
  ShippingCalculationPort,
  TaxCalculationPort,
} from "./ports";

function linesOf(session: CheckoutSession): CheckoutLineRef[] {
  return session.items.map((i) => ({
    productRef: i.productRef,
    quantity: i.quantity,
    unitPriceMinor: i.unitPriceMinor,
  }));
}

interface SessionDeps {
  readonly sessions: CheckoutSessionRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
}

export interface CheckoutSessionRef {
  readonly checkoutSessionId: string;
}
export interface CheckoutSessionOutput {
  readonly checkoutSessionId: string;
}

/** Requests the tax snapshot from Finance (via the port) and stores it — Checkout never computes tax. */
export class RequestTaxCalculation implements UseCase<
  CheckoutSessionRef,
  CheckoutSessionOutput,
  DomainError
> {
  constructor(
    private readonly deps: SessionDeps & {
      readonly tax: TaxCalculationPort;
      readonly idGenerator: IdGenerator;
      readonly clock: Clock;
    },
  ) {}

  async execute(input: CheckoutSessionRef): Promise<Result<CheckoutSessionOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<CheckoutSessionOutput, DomainError>>(async (tx) => {
      const session = await this.deps.sessions.findById(input.checkoutSessionId, tx);
      if (session === null) return err(new NotFoundError("Checkout session not found"));
      if (session.shippingAddress === null) {
        return err(new BusinessRuleError("A shipping address is required to request tax"));
      }
      const { taxMinor } = await this.deps.tax.calculate({
        lines: linesOf(session),
        shippingAddress: {
          country: session.shippingAddress.country,
          postalCode: session.shippingAddress.postalCode,
        },
        currency: session.currency,
      });
      try {
        session.applyTaxSnapshot(taxMinor);
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.sessions.save(session, tx);
      return ok({ checkoutSessionId: session.id.toString() });
    });
  }
}

export interface ShippingQuoteOutput {
  readonly options: readonly { readonly method: string; readonly amountMinor: number }[];
}

/** Requests shipping rate options from Shipping (via the port). Read-only — the caller then selects one. */
export class RequestShippingQuote implements UseCase<
  CheckoutSessionRef,
  ShippingQuoteOutput,
  DomainError
> {
  constructor(
    private readonly deps: {
      readonly sessions: CheckoutSessionRepository;
      readonly shipping: ShippingCalculationPort;
    },
  ) {}

  async execute(input: CheckoutSessionRef): Promise<Result<ShippingQuoteOutput, DomainError>> {
    const session = await this.deps.sessions.findById(input.checkoutSessionId);
    if (session === null) return err(new NotFoundError("Checkout session not found"));
    if (session.shippingAddress === null) {
      return err(new BusinessRuleError("A shipping address is required to quote shipping"));
    }
    const { options } = await this.deps.shipping.quote({
      shippingAddress: {
        country: session.shippingAddress.country,
        postalCode: session.shippingAddress.postalCode,
      },
      lines: linesOf(session),
      currency: session.currency,
    });
    return ok({ options });
  }
}

export interface ValidationOutput {
  readonly valid: boolean;
  readonly issues: readonly string[];
}

/** Asks Pricing + Inventory (via ports) to confirm the snapshotted prices + availability (no reserve). */
export class ValidateCheckout implements UseCase<
  CheckoutSessionRef,
  ValidationOutput,
  DomainError
> {
  constructor(
    private readonly deps: {
      readonly sessions: CheckoutSessionRepository;
      readonly pricing: PricingValidationPort;
      readonly inventory: InventoryValidationPort;
    },
  ) {}

  async execute(input: CheckoutSessionRef): Promise<Result<ValidationOutput, DomainError>> {
    const session = await this.deps.sessions.findById(input.checkoutSessionId);
    if (session === null) return err(new NotFoundError("Checkout session not found"));
    const lines = linesOf(session);
    const pricing = await this.deps.pricing.validate({ lines, currency: session.currency });
    const inventory = await this.deps.inventory.validate({ lines });
    const issues = [
      ...pricing.issues,
      ...inventory.availability
        .filter((a) => {
          const line = lines.find((l) => l.productRef === a.productRef);
          return line !== undefined && a.available < line.quantity;
        })
        .map((a) => `insufficient stock for ${a.productRef}`),
    ];
    return ok({ valid: pricing.valid && inventory.valid && issues.length === 0, issues });
  }
}

export interface ValidatePromotionInput extends CheckoutSessionRef {
  readonly couponCodes: readonly string[];
}
export interface ValidatePromotionOutput {
  readonly valid: boolean;
  readonly discountMinor: number;
}

/** Validates coupons/promotions with Promotions (via the port, reference only) and stores the discount snapshot. */
export class ValidatePromotion implements UseCase<
  ValidatePromotionInput,
  ValidatePromotionOutput,
  DomainError
> {
  constructor(
    private readonly deps: SessionDeps & { readonly promotion: PromotionValidationPort },
  ) {}

  async execute(
    input: ValidatePromotionInput,
  ): Promise<Result<ValidatePromotionOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<ValidatePromotionOutput, DomainError>>(async (tx) => {
      const session = await this.deps.sessions.findById(input.checkoutSessionId, tx);
      if (session === null) return err(new NotFoundError("Checkout session not found"));
      const lines = linesOf(session);
      const result = await this.deps.promotion.validate({
        couponCodes: input.couponCodes,
        subtotalMinor: session.subtotalMinor(),
        currency: session.currency,
        totalQuantity: lines.reduce((sum, l) => sum + l.quantity, 0),
        productRefs: lines.map((l) => l.productRef),
      });
      if (result.valid) {
        try {
          session.applyPromotionSnapshot(result.discountMinor);
        } catch (error) {
          if (isDomainError(error)) return err(error);
          throw error;
        }
        await this.deps.sessions.save(session, tx);
      }
      return ok({ valid: result.valid, discountMinor: result.discountMinor });
    });
  }
}

export interface RecalculateTotalsOutput {
  readonly checkoutSessionId: string;
  readonly grandTotalMinor: number;
}

/** Assembles the totals from the stored snapshots (sum only). Emits `checkout.recalculated`. */
export class RecalculateTotals implements UseCase<
  CheckoutSessionRef,
  RecalculateTotalsOutput,
  DomainError
> {
  constructor(
    private readonly deps: SessionDeps & {
      readonly idGenerator: IdGenerator;
      readonly clock: Clock;
    },
  ) {}

  async execute(input: CheckoutSessionRef): Promise<Result<RecalculateTotalsOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<RecalculateTotalsOutput, DomainError>>(async (tx) => {
      const session = await this.deps.sessions.findById(input.checkoutSessionId, tx);
      if (session === null) return err(new NotFoundError("Checkout session not found"));
      try {
        session.recalculateTotals(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.sessions.save(session, tx);
      return ok({
        checkoutSessionId: session.id.toString(),
        grandTotalMinor: session.totals?.grandTotalMinor ?? 0,
      });
    });
  }
}
