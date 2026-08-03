import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { LicensingChanged, type LicensingEventName } from "./events/licensing-changed.event";

export type InvoiceStatus = "draft" | "issued" | "paid" | "void";

export interface InvoiceLine {
  readonly description: string;
  readonly amountMinor: number;
}

interface InvoiceProps {
  readonly number: string;
  readonly tenantRef: string;
  readonly subscriptionRef: string;
  readonly currency: string;
  readonly lines: InvoiceLine[];
  status: InvoiceStatus;
  dueAt: Date | null;
  paymentRef: string | null;
}

/**
 * A subscription invoice. Collection is delegated to the Payments port (ADR-0012 — Licensing never talks to a PSP
 * directly); settled amounts are posted to the Finance ledger (ADR-0024). Lifecycle draft → issued → paid | void.
 */
export class Invoice extends AggregateRoot<InvoiceProps> {
  static draft(id: UniqueEntityId, input: { readonly number: string; readonly tenantRef: string; readonly subscriptionRef: string; readonly currency: string; readonly lines: readonly InvoiceLine[]; readonly dueAt?: Date | null }): Invoice {
    if (input.number.trim().length === 0) throw new BusinessRuleError("An invoice needs a number");
    if (input.currency.trim().length !== 3) throw new BusinessRuleError("Invoice currency must be a 3-letter code");
    if (input.lines.length === 0) throw new BusinessRuleError("An invoice needs at least one line");
    for (const line of input.lines) if (!Number.isInteger(line.amountMinor) || line.amountMinor < 0) throw new BusinessRuleError("Invoice line amounts must be non-negative integers");
    const invoice = new Invoice({ number: input.number.trim(), tenantRef: input.tenantRef, subscriptionRef: input.subscriptionRef, currency: input.currency.trim().toUpperCase(), lines: input.lines.map((l) => ({ description: l.description, amountMinor: l.amountMinor })), status: "draft", dueAt: input.dueAt ?? null, paymentRef: null }, id);
    return invoice;
  }

  static reconstitute(id: UniqueEntityId, base: { readonly number: string; readonly tenantRef: string; readonly subscriptionRef: string; readonly currency: string; readonly lines: readonly InvoiceLine[]; readonly status: InvoiceStatus; readonly dueAt: Date | null; readonly paymentRef: string | null; readonly version: number }): Invoice {
    return new Invoice({ number: base.number, tenantRef: base.tenantRef, subscriptionRef: base.subscriptionRef, currency: base.currency, lines: base.lines.map((l) => ({ ...l })), status: base.status, dueAt: base.dueAt, paymentRef: base.paymentRef }, id, base.version);
  }

  issue(eventId: string, occurredAt: Date): void {
    if (this.props.status !== "draft") throw new BusinessRuleError(`Cannot issue an invoice in "${this.props.status}"`);
    this.props.status = "issued";
    this.emit("licensing.invoice.issued", eventId, occurredAt);
  }

  /** Marks the invoice paid (after the Payments port confirms collection). Idempotent. */
  markPaid(paymentRef: string, eventId: string, occurredAt: Date): void {
    if (this.props.status === "paid") return;
    if (this.props.status !== "issued") throw new BusinessRuleError(`Cannot pay an invoice in "${this.props.status}"`);
    this.props.status = "paid";
    this.props.paymentRef = paymentRef;
    this.emit("licensing.invoice.paid", eventId, occurredAt);
  }

  void(eventId: string, occurredAt: Date): void {
    if (this.props.status === "paid") throw new BusinessRuleError("A paid invoice cannot be voided");
    this.props.status = "void";
    this.emit("licensing.invoice.voided", eventId, occurredAt);
  }

  get number(): string { return this.props.number; }
  get tenantRef(): string { return this.props.tenantRef; }
  get subscriptionRef(): string { return this.props.subscriptionRef; }
  get currency(): string { return this.props.currency; }
  get lines(): readonly InvoiceLine[] { return this.props.lines; }
  get totalMinor(): number { return this.props.lines.reduce((sum, l) => sum + l.amountMinor, 0); }
  get status(): InvoiceStatus { return this.props.status; }
  get dueAt(): Date | null { return this.props.dueAt; }
  get paymentRef(): string | null { return this.props.paymentRef; }

  private emit(event: LicensingEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new LicensingChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "invoice", key: this.props.number, event, status: this.props.status }));
  }
}
