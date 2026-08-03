import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { LicensingChanged, type LicensingEventName } from "./events/licensing-changed.event";

export type CreditStatus = "granted" | "consumed" | "expired";

interface CreditProps {
  readonly key: string;
  readonly tenantRef: string;
  /** The credit resource — a currency code (monetary credit) or a resource key (e.g. `ai_credits`). */
  readonly resource: string;
  readonly amount: number;
  remaining: number;
  reason: string;
  status: CreditStatus;
  expiresAt: Date | null;
}

/** A granted credit (monetary or resource). Grant → consume (partial/full) → expired. Auditable + event-sourced. */
export class Credit extends AggregateRoot<CreditProps> {
  static grant(id: UniqueEntityId, input: { readonly key: string; readonly tenantRef: string; readonly resource: string; readonly amount: number; readonly reason?: string; readonly expiresAt?: Date | null }, eventId: string, occurredAt: Date): Credit {
    if (input.tenantRef.trim().length === 0 || input.resource.trim().length === 0) throw new BusinessRuleError("A credit needs a tenant and a resource");
    if (!Number.isFinite(input.amount) || input.amount <= 0) throw new BusinessRuleError("A credit amount must be positive");
    const credit = new Credit({ key: input.key.trim(), tenantRef: input.tenantRef.trim(), resource: input.resource.trim(), amount: input.amount, remaining: input.amount, reason: input.reason ?? "", status: "granted", expiresAt: input.expiresAt ?? null }, id);
    credit.emit("licensing.credit.granted", eventId, occurredAt);
    return credit;
  }

  static reconstitute(id: UniqueEntityId, base: { readonly key: string; readonly tenantRef: string; readonly resource: string; readonly amount: number; readonly remaining: number; readonly reason: string; readonly status: CreditStatus; readonly expiresAt: Date | null; readonly version: number }): Credit {
    return new Credit({ key: base.key, tenantRef: base.tenantRef, resource: base.resource, amount: base.amount, remaining: base.remaining, reason: base.reason, status: base.status, expiresAt: base.expiresAt }, id, base.version);
  }

  consume(amount: number, eventId: string, occurredAt: Date): void {
    if (this.props.status !== "granted") throw new BusinessRuleError(`Cannot consume a "${this.props.status}" credit`);
    if (!Number.isFinite(amount) || amount <= 0) throw new BusinessRuleError("Consume amount must be positive");
    if (amount > this.props.remaining) throw new BusinessRuleError("Insufficient credit remaining");
    this.props.remaining -= amount;
    if (this.props.remaining === 0) this.props.status = "consumed";
    this.emit("licensing.credit.consumed", eventId, occurredAt);
  }

  expire(eventId: string, occurredAt: Date): void {
    if (this.props.status !== "granted") throw new BusinessRuleError(`Cannot expire a "${this.props.status}" credit`);
    this.props.status = "expired";
    this.emit("licensing.credit.expired", eventId, occurredAt);
  }

  get key(): string { return this.props.key; }
  get tenantRef(): string { return this.props.tenantRef; }
  get resource(): string { return this.props.resource; }
  get amount(): number { return this.props.amount; }
  get remaining(): number { return this.props.remaining; }
  get reason(): string { return this.props.reason; }
  get status(): CreditStatus { return this.props.status; }
  get expiresAt(): Date | null { return this.props.expiresAt; }

  private emit(event: LicensingEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new LicensingChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "credit", key: this.props.key, event, status: this.props.status }));
  }
}
