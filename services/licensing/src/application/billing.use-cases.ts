import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError, isDomainError } from "@platform/utils";
import { Credit } from "../domain/credit";
import { Invoice, type InvoiceLineItem } from "../domain/invoice";
import type { CreditRepository, InvoiceRepository } from "../domain/repositories";
import type { FinanceLedgerPort, PaymentsPort } from "./ports";

export interface BillingDeps {
  readonly invoices: InvoiceRepository;
  readonly credits: CreditRepository;
  readonly payments: PaymentsPort;
  readonly financeLedger: FinanceLedgerPort;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface IdOutput {
  readonly id: string;
}

export interface CreateInvoiceInput {
  readonly tenantRef: string;
  readonly subscriptionRef: string;
  readonly currency: string;
  readonly lineItems: readonly InvoiceLineItem[];
}

/** Creates a draft invoice. */
export class CreateInvoice implements UseCase<CreateInvoiceInput, IdOutput, DomainError> {
  private readonly deps: BillingDeps;

  constructor(deps: BillingDeps) {
    this.deps = deps;
  }

  async execute(input: CreateInvoiceInput): Promise<Result<IdOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<IdOutput, DomainError>>(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const invoice = Invoice.createDraft(
        id,
        input.tenantRef,
        input.subscriptionRef,
        input.currency,
        input.lineItems,
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      await this.deps.invoices.save(invoice, tx);
      return ok({ id: id.toString() });
    });
  }
}

export interface InvoiceIdInput {
  readonly invoiceId: string;
}

/** Issues a draft invoice. */
export class IssueInvoice implements UseCase<InvoiceIdInput, IdOutput, DomainError> {
  private readonly deps: BillingDeps;

  constructor(deps: BillingDeps) {
    this.deps = deps;
  }

  async execute(input: InvoiceIdInput): Promise<Result<IdOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<IdOutput, DomainError>>(async (tx) => {
      const invoice = await this.deps.invoices.findById(input.invoiceId, tx);
      if (invoice === null) return err(new NotFoundError("Invoice not found"));
      try {
        invoice.issue(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.invoices.save(invoice, tx);
      return ok({ id: invoice.id.toString() });
    });
  }
}

/**
 * Collects an issued invoice through the Payments port and posts the settled amount to the
 * Finance ledger (ADR-0018 Sprint-5.5 addendum §B) — Licensing never talks to a PSP directly.
 */
export class CollectInvoice implements UseCase<InvoiceIdInput, IdOutput, DomainError> {
  private readonly deps: BillingDeps;

  constructor(deps: BillingDeps) {
    this.deps = deps;
  }

  async execute(input: InvoiceIdInput): Promise<Result<IdOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<IdOutput, DomainError>>(async (tx) => {
      const invoice = await this.deps.invoices.findById(input.invoiceId, tx);
      if (invoice === null) return err(new NotFoundError("Invoice not found"));

      try {
        const collected = await this.deps.payments.collect(
          invoice.tenantRef,
          invoice.total,
          invoice.currency,
        );
        invoice.markPaid(
          collected.reference,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
        await this.deps.invoices.save(invoice, tx);
        await this.deps.financeLedger.postSettlement(
          invoice.tenantRef,
          invoice.total,
          invoice.currency,
          collected.reference,
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        invoice.markFailed(this.deps.idGenerator.generate(), this.deps.clock.now());
        await this.deps.invoices.save(invoice, tx);
        throw error;
      }
      return ok({ id: invoice.id.toString() });
    });
  }
}

export interface GrantCreditInput {
  readonly tenantRef: string;
  readonly amount: number;
  readonly reason: string;
}

/** Grants a billing credit. */
export class GrantCredit implements UseCase<GrantCreditInput, IdOutput, DomainError> {
  private readonly deps: BillingDeps;

  constructor(deps: BillingDeps) {
    this.deps = deps;
  }

  async execute(input: GrantCreditInput): Promise<Result<IdOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<IdOutput, DomainError>>(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const credit = Credit.grant(
        id,
        input.tenantRef,
        input.amount,
        input.reason,
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      await this.deps.credits.save(credit, tx);
      return ok({ id: id.toString() });
    });
  }
}

export interface CreditIdInput {
  readonly creditId: string;
}

export interface ConsumeCreditInput extends CreditIdInput {
  readonly amount: number;
}

/** Consumes part (or all) of a granted credit. */
export class ConsumeCredit implements UseCase<ConsumeCreditInput, IdOutput, DomainError> {
  private readonly deps: BillingDeps;

  constructor(deps: BillingDeps) {
    this.deps = deps;
  }

  async execute(input: ConsumeCreditInput): Promise<Result<IdOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<IdOutput, DomainError>>(async (tx) => {
      const credit = await this.deps.credits.findById(input.creditId, tx);
      if (credit === null) return err(new NotFoundError("Credit not found"));
      try {
        credit.consume(input.amount, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.credits.save(credit, tx);
      return ok({ id: credit.id.toString() });
    });
  }
}

/** Expires a granted credit. */
export class ExpireCredit implements UseCase<CreditIdInput, IdOutput, DomainError> {
  private readonly deps: BillingDeps;

  constructor(deps: BillingDeps) {
    this.deps = deps;
  }

  async execute(input: CreditIdInput): Promise<Result<IdOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<IdOutput, DomainError>>(async (tx) => {
      const credit = await this.deps.credits.findById(input.creditId, tx);
      if (credit === null) return err(new NotFoundError("Credit not found"));
      try {
        credit.expire(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.credits.save(credit, tx);
      return ok({ id: credit.id.toString() });
    });
  }
}
