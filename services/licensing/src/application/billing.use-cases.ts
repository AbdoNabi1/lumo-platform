import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import type { UsageRecord } from "@platform/usage";
import { Credit } from "../domain/credit";
import { Invoice, type InvoiceLine } from "../domain/invoice";
import type { CreditRepository, InvoiceRepository, UsageCounterRepository } from "../domain/repositories";
import { UsageCounter } from "../domain/usage-counter";
import type { BillingCollectionPort, LedgerPostingPort } from "./ports";

export interface BillingDeps {
  readonly counters: UsageCounterRepository;
  readonly invoices: InvoiceRepository;
  readonly credits: CreditRepository;
  readonly billing: BillingCollectionPort;
  readonly ledger: LedgerPostingPort;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

function periodOf(occurredAt: string): string {
  return occurredAt.length >= 7 ? occurredAt.slice(0, 7) : "all";
}

export interface UsageCounterOutput {
  readonly key: string;
  readonly resource: string;
  readonly current: number;
  readonly limit: number | null;
  readonly exceeded: boolean;
}

function present(counter: UsageCounter): UsageCounterOutput {
  return { key: counter.key, resource: counter.resource, current: counter.current, limit: counter.limit, exceeded: counter.exceeded };
}

/**
 * Consumes a generic `platform.usage.recorded` record into the tenant×resource×period counter (event-sourced;
 * Licensing owns no source data). Idempotent-friendly: creates the counter on first sight, then increments.
 */
export class MeterUsage implements UseCase<UsageRecord, UsageCounterOutput, DomainError> {
  constructor(private readonly deps: BillingDeps) {}
  async execute(record: UsageRecord): Promise<Result<UsageCounterOutput, DomainError>> {
    const period = periodOf(record.occurredAt);
    const key = `${record.tenant}:${record.resource}:${period}`;
    return this.deps.unitOfWork.run<Result<UsageCounterOutput, DomainError>>(async (tx) => {
      let counter = await this.deps.counters.findByKey(key, tx);
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      try {
        if (counter === null) counter = UsageCounter.open(UniqueEntityId.from(this.deps.idGenerator.generate()), { tenantRef: record.tenant, resource: record.resource, period }, eventId, now);
        counter.record(record.amount, this.deps.idGenerator.generate(), now);
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.counters.save(counter, tx);
      return ok(present(counter));
    });
  }
}

export interface UsageCounterActionInput {
  readonly key: string;
  readonly action: "reset" | "set_limit";
  readonly limit?: number | null;
}

/** Resets a usage counter or sets its limit (Operations actions). */
export class UpdateUsageCounter implements UseCase<UsageCounterActionInput, UsageCounterOutput, DomainError> {
  constructor(private readonly deps: BillingDeps) {}
  async execute(input: UsageCounterActionInput): Promise<Result<UsageCounterOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<UsageCounterOutput, DomainError>>(async (tx) => {
      const counter = await this.deps.counters.findByKey(input.key, tx);
      if (counter === null) return err(new NotFoundError("Usage counter not found"));
      try {
        if (input.action === "reset") counter.reset(this.deps.idGenerator.generate(), this.deps.clock.now());
        else if (input.action === "set_limit") counter.setLimit(input.limit ?? null, this.deps.idGenerator.generate(), this.deps.clock.now());
        else throw new BusinessRuleError(`"${input.action as string}" is not a permitted counter action`);
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.counters.save(counter, tx);
      return ok(present(counter));
    });
  }
}

export interface InvoiceOutput {
  readonly number: string;
  readonly status: string;
  readonly totalMinor: number;
  readonly paymentRef?: string;
}

function presentInvoice(invoice: Invoice): InvoiceOutput {
  return { number: invoice.number, status: invoice.status, totalMinor: invoice.totalMinor, ...(invoice.paymentRef !== null ? { paymentRef: invoice.paymentRef } : {}) };
}

export interface IssueInvoiceInput {
  readonly number: string;
  readonly tenantRef: string;
  readonly subscriptionRef: string;
  readonly currency: string;
  readonly lines: readonly InvoiceLine[];
  readonly dueAt?: string;
}

/** Creates + issues an invoice, collects it via Payments, marks it paid, and posts it to Finance. Idempotent per number. */
export class IssueInvoice implements UseCase<IssueInvoiceInput, InvoiceOutput, DomainError> {
  constructor(private readonly deps: BillingDeps) {}
  async execute(input: IssueInvoiceInput): Promise<Result<InvoiceOutput, DomainError>> {
    const existing = await this.deps.invoices.findByNumber(input.number);
    if (existing !== null) return ok(presentInvoice(existing));
    const dueAt = input.dueAt !== undefined ? new Date(input.dueAt) : null;

    // 1) create + issue (own tx)
    const issued = await this.deps.unitOfWork.run<Result<Invoice, DomainError>>(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let invoice: Invoice;
      try {
        invoice = Invoice.draft(id, { number: input.number, tenantRef: input.tenantRef, subscriptionRef: input.subscriptionRef, currency: input.currency, lines: input.lines, dueAt });
        invoice.issue(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.invoices.save(invoice, tx);
      return ok(invoice);
    });
    if (!issued.ok) return err(issued.error);

    // 2) collect via Payments (ADR-0012), then mark paid + post to Finance (ADR-0024)
    const collection = await this.deps.billing.collect({ invoiceNumber: input.number, tenantRef: input.tenantRef, amountMinor: issued.value.totalMinor, currency: issued.value.currency });
    await this.deps.ledger.post({ invoiceNumber: input.number, tenantRef: input.tenantRef, amountMinor: issued.value.totalMinor, currency: issued.value.currency, paymentRef: collection.paymentRef });

    return this.deps.unitOfWork.run<Result<InvoiceOutput, DomainError>>(async (tx) => {
      const invoice = await this.deps.invoices.findByNumber(input.number, tx);
      if (invoice === null) return err(new NotFoundError("Invoice not found"));
      try {
        invoice.markPaid(collection.paymentRef, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.invoices.save(invoice, tx);
      return ok(presentInvoice(invoice));
    });
  }
}

export interface CreditOutput {
  readonly key: string;
  readonly resource: string;
  readonly remaining: number;
  readonly status: string;
}

function presentCredit(credit: Credit): CreditOutput {
  return { key: credit.key, resource: credit.resource, remaining: credit.remaining, status: credit.status };
}

export interface GrantCreditInput {
  readonly key: string;
  readonly tenantRef: string;
  readonly resource: string;
  readonly amount: number;
  readonly reason?: string;
  readonly expiresAt?: string;
}

/** Grants a credit (monetary or resource) to a tenant; idempotent per key. */
export class GrantCredit implements UseCase<GrantCreditInput, CreditOutput, DomainError> {
  constructor(private readonly deps: BillingDeps) {}
  async execute(input: GrantCreditInput): Promise<Result<CreditOutput, DomainError>> {
    const expiresAt = input.expiresAt !== undefined ? new Date(input.expiresAt) : null;
    return this.deps.unitOfWork.run<Result<CreditOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.credits.findByKey(input.key, tx);
      if (existing !== null) return ok(presentCredit(existing));
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let credit: Credit;
      try {
        credit = Credit.grant(id, { key: input.key, tenantRef: input.tenantRef, resource: input.resource, amount: input.amount, ...(input.reason !== undefined ? { reason: input.reason } : {}), expiresAt }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.credits.save(credit, tx);
      return ok(presentCredit(credit));
    });
  }
}

export interface CreditActionInput {
  readonly key: string;
  readonly action: "consume" | "expire";
  readonly amount?: number;
}

/** Consumes or expires a credit. */
export class UpdateCredit implements UseCase<CreditActionInput, CreditOutput, DomainError> {
  constructor(private readonly deps: BillingDeps) {}
  async execute(input: CreditActionInput): Promise<Result<CreditOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<CreditOutput, DomainError>>(async (tx) => {
      const credit = await this.deps.credits.findByKey(input.key, tx);
      if (credit === null) return err(new NotFoundError("Credit not found"));
      try {
        if (input.action === "consume") credit.consume(input.amount ?? 0, this.deps.idGenerator.generate(), this.deps.clock.now());
        else if (input.action === "expire") credit.expire(this.deps.idGenerator.generate(), this.deps.clock.now());
        else throw new BusinessRuleError(`"${input.action as string}" is not a permitted credit action`);
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.credits.save(credit, tx);
      return ok(presentCredit(credit));
    });
  }
}
