import {
  AggregateRoot,
  BusinessRuleError,
  type Money,
  type ProductRef,
  ValidationError,
  type UniqueEntityId,
} from "@platform/domain";
import { err, ok, type Result } from "@platform/types";
import { PriceChanged } from "./events/price-changed.event";
import { PricePublished } from "./events/price-published.event";

/** A price is authored as a `draft` and `published` when it becomes the authoritative price. */
export type PriceStatus = "draft" | "published";

export interface NewPrice {
  readonly amount: Money;
  readonly compareAt?: Money;
  readonly cost?: Money;
  readonly effectiveFrom?: Date;
  readonly effectiveTo?: Date;
  readonly taxClassRef?: string;
}

interface PriceProps {
  readonly priceListId: string;
  readonly product: ProductRef;
  amount: Money;
  compareAt?: Money;
  cost?: Money;
  effectiveFrom?: Date;
  effectiveTo?: Date;
  taxClassRef?: string;
  status: PriceStatus;
}

function sameCurrency(
  base: Money,
  other: Money | undefined,
  field: string,
): ValidationError | null {
  if (other !== undefined && other.currency !== base.currency) {
    return new ValidationError("Invalid price", [
      { field, message: `must be in the base currency (${base.currency})` },
    ]);
  }
  return null;
}

function windowOrdered(from?: Date, to?: Date): ValidationError | null {
  if (from !== undefined && to !== undefined && from.getTime() >= to.getTime()) {
    return new ValidationError("Invalid price", [
      { field: "effectiveTo", message: "must be after effectiveFrom" },
    ]);
  }
  return null;
}

/**
 * A product's price within a price list — Pricing owns the numbers (base amount, compare-at, cost),
 * the effective window (scheduling), the tax-class classification (a reference; the RATE is Finance's,
 * ADR-0024), and the publication state. It owns NO inventory, cart or checkout logic. Raises
 * `price.changed` and `price.published`.
 */
export class Price extends AggregateRoot<PriceProps> {
  static create(
    id: UniqueEntityId,
    priceListId: string,
    product: ProductRef,
    params: NewPrice,
  ): Result<Price, ValidationError> {
    const compareIssue = sameCurrency(params.amount, params.compareAt, "compareAt");
    if (compareIssue) return err(compareIssue);
    const costIssue = sameCurrency(params.amount, params.cost, "cost");
    if (costIssue) return err(costIssue);
    const windowIssue = windowOrdered(params.effectiveFrom, params.effectiveTo);
    if (windowIssue) return err(windowIssue);
    return ok(
      new Price(
        {
          priceListId,
          product,
          amount: params.amount,
          compareAt: params.compareAt,
          cost: params.cost,
          effectiveFrom: params.effectiveFrom,
          effectiveTo: params.effectiveTo,
          taxClassRef: params.taxClassRef,
          status: "draft",
        },
        id,
      ),
    );
  }

  /** Rebuilds a persisted price — no events, persisted `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    priceListId: string,
    product: ProductRef,
    amount: Money,
    version: number,
    status: PriceStatus = "draft",
    compareAt?: Money,
    cost?: Money,
    effectiveFrom?: Date,
    effectiveTo?: Date,
    taxClassRef?: string,
  ): Price {
    return new Price(
      {
        priceListId,
        product,
        amount,
        compareAt,
        cost,
        effectiveFrom,
        effectiveTo,
        taxClassRef,
        status,
      },
      id,
      version,
    );
  }

  /** Changes the base amount (and optionally compare-at/cost). Emits `price.changed`. */
  change(
    amount: Money,
    opts: { compareAt?: Money; cost?: Money },
    eventId: string,
    occurredAt: Date,
  ): Result<void, ValidationError> {
    const compareIssue = sameCurrency(amount, opts.compareAt, "compareAt");
    if (compareIssue) return err(compareIssue);
    const costIssue = sameCurrency(amount, opts.cost, "cost");
    if (costIssue) return err(costIssue);
    this.props.amount = amount;
    this.props.compareAt = opts.compareAt;
    this.props.cost = opts.cost;
    this.addDomainEvent(
      new PriceChanged(
        { eventId, aggregateId: this.id, occurredAt },
        {
          priceListId: this.props.priceListId,
          productId: this.props.product.value,
          amountMinor: amount.amountMinor,
          currency: amount.currency,
          ...(opts.compareAt ? { compareAtMinor: opts.compareAt.amountMinor } : {}),
          ...(opts.cost ? { costMinor: opts.cost.amountMinor } : {}),
        },
      ),
    );
    return ok(undefined);
  }

  /** Sets the effective window (a future `from` makes a published price *scheduled*). */
  setEffectiveWindow(from?: Date, to?: Date): Result<void, ValidationError> {
    const issue = windowOrdered(from, to);
    if (issue) return err(issue);
    this.props.effectiveFrom = from;
    this.props.effectiveTo = to;
    return ok(undefined);
  }

  /** Assigns (or clears) the tax-class classification. Pricing owns the class ref, never the rate. */
  assignTaxClass(taxClassRef?: string): void {
    this.props.taxClassRef = taxClassRef;
  }

  publish(eventId: string, occurredAt: Date): Result<void, BusinessRuleError> {
    if (this.props.status === "published") {
      return err(new BusinessRuleError("Price is already published"));
    }
    this.props.status = "published";
    this.addDomainEvent(
      new PricePublished(
        { eventId, aggregateId: this.id, occurredAt },
        {
          priceListId: this.props.priceListId,
          productId: this.props.product.value,
          amountMinor: this.props.amount.amountMinor,
          currency: this.props.amount.currency,
          ...(this.props.compareAt ? { compareAtMinor: this.props.compareAt.amountMinor } : {}),
          ...(this.props.effectiveFrom
            ? { effectiveFrom: this.props.effectiveFrom.toISOString() }
            : {}),
          ...(this.props.effectiveTo ? { effectiveTo: this.props.effectiveTo.toISOString() } : {}),
          ...(this.props.taxClassRef ? { taxClassRef: this.props.taxClassRef } : {}),
        },
      ),
    );
    return ok(undefined);
  }

  unpublish(): Result<void, BusinessRuleError> {
    if (this.props.status !== "published") {
      return err(new BusinessRuleError("Only a published price can be unpublished"));
    }
    this.props.status = "draft";
    return ok(undefined);
  }

  /** A published price whose effective window starts in the future. */
  isScheduled(now: Date): boolean {
    return (
      this.props.status === "published" &&
      this.props.effectiveFrom !== undefined &&
      this.props.effectiveFrom.getTime() > now.getTime()
    );
  }

  get priceListId(): string {
    return this.props.priceListId;
  }
  get product(): ProductRef {
    return this.props.product;
  }
  get amount(): Money {
    return this.props.amount;
  }
  get compareAt(): Money | undefined {
    return this.props.compareAt;
  }
  get cost(): Money | undefined {
    return this.props.cost;
  }
  get effectiveFrom(): Date | undefined {
    return this.props.effectiveFrom;
  }
  get effectiveTo(): Date | undefined {
    return this.props.effectiveTo;
  }
  get taxClassRef(): string | undefined {
    return this.props.taxClassRef;
  }
  get status(): PriceStatus {
    return this.props.status;
  }
}
