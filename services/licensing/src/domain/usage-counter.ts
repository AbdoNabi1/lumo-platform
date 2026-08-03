import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { LicensingChanged, type LicensingEventName } from "./events/licensing-changed.event";

interface UsageCounterProps {
  readonly key: string;
  readonly tenantRef: string;
  readonly resource: string;
  readonly period: string;
  current: number;
  limit: number | null;
}

/**
 * A per-tenant × resource × period usage counter. **Event-sourced from the generic `platform.usage.recorded`
 * contract** — Licensing owns no source data and generates no usage; it only consumes and aggregates (ADR-0018
 * addendum §C). A null limit is unmetered; `remaining`/`exceeded` support the entitlement guard.
 */
export class UsageCounter extends AggregateRoot<UsageCounterProps> {
  static open(id: UniqueEntityId, input: { readonly tenantRef: string; readonly resource: string; readonly period: string; readonly limit?: number | null }, eventId: string, occurredAt: Date): UsageCounter {
    if (input.tenantRef.trim().length === 0 || input.resource.trim().length === 0) throw new BusinessRuleError("A usage counter needs a tenant and a resource");
    const key = `${input.tenantRef.trim()}:${input.resource.trim()}:${input.period}`;
    const counter = new UsageCounter({ key, tenantRef: input.tenantRef.trim(), resource: input.resource.trim(), period: input.period, current: 0, limit: input.limit ?? null }, id);
    counter.emit("licensing.usage_counter.recorded", eventId, occurredAt);
    return counter;
  }

  static reconstitute(id: UniqueEntityId, base: { readonly key: string; readonly tenantRef: string; readonly resource: string; readonly period: string; readonly current: number; readonly limit: number | null; readonly version: number }): UsageCounter {
    return new UsageCounter({ key: base.key, tenantRef: base.tenantRef, resource: base.resource, period: base.period, current: base.current, limit: base.limit }, id, base.version);
  }

  /** Increments the counter by a metered amount (consumed from `platform.usage.recorded`). */
  record(amount: number, eventId: string, occurredAt: Date): void {
    if (!Number.isFinite(amount) || amount < 0) throw new BusinessRuleError("Usage amount must be non-negative");
    this.props.current += amount;
    this.emit("licensing.usage_counter.recorded", eventId, occurredAt);
  }

  reset(eventId: string, occurredAt: Date): void {
    this.props.current = 0;
    this.emit("licensing.usage_counter.reset", eventId, occurredAt);
  }

  setLimit(limit: number | null, eventId: string, occurredAt: Date): void {
    if (limit !== null && (!Number.isFinite(limit) || limit < 0)) throw new BusinessRuleError("A limit must be non-negative");
    this.props.limit = limit;
    this.emit("licensing.usage_counter.recorded", eventId, occurredAt);
  }

  get key(): string { return this.props.key; }
  get tenantRef(): string { return this.props.tenantRef; }
  get resource(): string { return this.props.resource; }
  get period(): string { return this.props.period; }
  get current(): number { return this.props.current; }
  get limit(): number | null { return this.props.limit; }
  get remaining(): number | null { return this.props.limit === null ? null : Math.max(0, this.props.limit - this.props.current); }
  get exceeded(): boolean { return this.props.limit !== null && this.props.current > this.props.limit; }

  private emit(event: LicensingEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new LicensingChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "usage_counter", key: this.props.key, event, status: this.exceeded ? "exceeded" : "ok" }));
  }
}
