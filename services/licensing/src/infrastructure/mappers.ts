import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Credit, type CreditStatus } from "../domain/credit";
import { Invoice, type InvoiceLine, type InvoiceStatus } from "../domain/invoice";
import { MerchantCapabilities, type CapabilityGrant, type CapabilitySource } from "../domain/merchant-capabilities";
import { MerchantFeatureOverride, type OverrideEffect, type OverrideLevel } from "../domain/merchant-feature-override";
import { Plan, type PlanTier } from "../domain/plan";
import { PlanVersion, type PlanVersionStatus } from "../domain/plan-version";
import { Subscription, type SubscriptionState } from "../domain/subscription";
import { UsageCounter } from "../domain/usage-counter";
import { PlanLimits, PlanPricing, type BillingCycle } from "../domain/value-objects/plan-spec";

// Named interfaces do not satisfy Prisma's `InputJsonValue` (no index signature); this structural type does.
type JsonWritable = string | number | boolean | { [key: string]: JsonWritable } | JsonWritable[];

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function numberRecord(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) if (typeof v === "number") out[k] = v;
  }
  return out;
}

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt licensing row: invalid ${what} (${result.error.message})`);
  return result.value;
}

/* ----------------------------------------- Plan ----------------------------------------- */

export interface PlanRow {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly tier: string;
  readonly publishedVersionNumber: number | null;
  readonly versions: unknown;
  readonly version: number;
}

interface StoredPricing { readonly basePriceMinor: number; readonly currency: string; readonly billingCycle: BillingCycle; readonly trialDays: number; readonly credits: Record<string, number> }
interface StoredVersion { readonly id: string; readonly versionNumber: number; readonly status: PlanVersionStatus; readonly limits: Record<string, number>; readonly featureEntitlements: string[]; readonly pricing: StoredPricing; readonly scheduledAt: string | null }

function pricingToJson(p: PlanPricing): JsonWritable {
  return { basePriceMinor: p.basePriceMinor, currency: p.currency, billingCycle: p.billingCycle, trialDays: p.trialDays, credits: { ...p.credits } };
}

export class PlanMapper {
  static toDomain(row: PlanRow): Plan {
    const versions = toArray(row.versions).map((raw) => {
      const v = raw as StoredVersion;
      const pricing = must(PlanPricing.create(v.pricing), "pricing");
      const limits = must(PlanLimits.create(v.limits), "limits");
      return PlanVersion.reconstitute(UniqueEntityId.from(v.id), { versionNumber: v.versionNumber, status: v.status, limits, featureEntitlements: v.featureEntitlements ?? [], pricing, scheduledAt: v.scheduledAt ? new Date(v.scheduledAt) : null });
    });
    return Plan.reconstitute(UniqueEntityId.from(row.id), { key: row.key, name: row.name, tier: row.tier as PlanTier, publishedVersionNumber: row.publishedVersionNumber, version: row.version }, { versions });
  }
  static toRow(plan: Plan, tenantId: string) {
    return { id: plan.id.toString(), tenantId, version: 1, key: plan.key, tier: plan.tier, ...PlanMapper.fields(plan) };
  }
  static toUpdate(plan: Plan) { return PlanMapper.fields(plan); }
  private static fields(plan: Plan) {
    const versions: JsonWritable = plan.versions.map((v) => ({ id: v.id.toString(), versionNumber: v.versionNumber, status: v.status, limits: { ...v.limits.values }, featureEntitlements: [...v.featureEntitlements], pricing: pricingToJson(v.pricing), scheduledAt: v.scheduledAt === null ? "" : v.scheduledAt.toISOString() }));
    return { name: plan.name, publishedVersionNumber: plan.publishedVersionNumber, versions };
  }
}

/* -------------------------------------- Subscription ------------------------------------ */

export interface SubscriptionRow {
  readonly id: string; readonly tenantRef: string; readonly planKey: string; readonly planVersionNumber: number;
  readonly state: string; readonly trialEndsAt: Date | null; readonly currentPeriodEnd: Date | null;
  readonly paused: boolean; readonly resumeAt: Date | null; readonly renewalSchedule: string | null;
  readonly gracePeriodDays: number | null; readonly retryPolicy: string | null; readonly cancellationReason: string | null;
  readonly version: number;
}

export class SubscriptionMapper {
  static toDomain(row: SubscriptionRow): Subscription {
    return Subscription.reconstitute(UniqueEntityId.from(row.id), {
      tenantRef: row.tenantRef, planKey: row.planKey, planVersionNumber: row.planVersionNumber, state: row.state as SubscriptionState,
      trialEndsAt: row.trialEndsAt, currentPeriodEnd: row.currentPeriodEnd, paused: row.paused, resumeAt: row.resumeAt,
      renewalSchedule: row.renewalSchedule, gracePeriodDays: row.gracePeriodDays, retryPolicy: row.retryPolicy, cancellationReason: row.cancellationReason, version: row.version,
    });
  }
  static toRow(s: Subscription, tenantId: string) {
    return { id: s.id.toString(), tenantId, version: 1, tenantRef: s.tenantRef, ...SubscriptionMapper.fields(s) };
  }
  static toUpdate(s: Subscription) { return SubscriptionMapper.fields(s); }
  private static fields(s: Subscription) {
    return { planKey: s.planKey, planVersionNumber: s.planVersionNumber, state: s.state, trialEndsAt: s.trialEndsAt, currentPeriodEnd: s.currentPeriodEnd, paused: s.paused, resumeAt: s.resumeAt, renewalSchedule: s.renewalSchedule, gracePeriodDays: s.gracePeriodDays, retryPolicy: s.retryPolicy, cancellationReason: s.cancellationReason };
  }
}

/* ---------------------------------- MerchantCapabilities -------------------------------- */

export interface MerchantCapabilitiesRow {
  readonly id: string; readonly key: string; readonly tenantRef: string; readonly featureKey: string;
  readonly effect: string; readonly source: string; readonly expiresAt: Date | null; readonly reason: string;
  readonly notes: string; readonly active: boolean; readonly history: unknown; readonly version: number;
}

export class MerchantCapabilitiesMapper {
  static toDomain(row: MerchantCapabilitiesRow): MerchantCapabilities {
    const history = toArray(row.history).map((raw) => raw as CapabilityGrant);
    return MerchantCapabilities.reconstitute(UniqueEntityId.from(row.id), { key: row.key, tenantRef: row.tenantRef, featureKey: row.featureKey, effect: row.effect as OverrideEffect, source: row.source as CapabilitySource, expiresAt: row.expiresAt, reason: row.reason, notes: row.notes, active: row.active, version: row.version }, { history });
  }
  static toRow(c: MerchantCapabilities, tenantId: string) {
    return { id: c.id.toString(), tenantId, version: 1, key: c.key, tenantRef: c.tenantRef, featureKey: c.featureKey, ...MerchantCapabilitiesMapper.fields(c) };
  }
  static toUpdate(c: MerchantCapabilities) { return MerchantCapabilitiesMapper.fields(c); }
  private static fields(c: MerchantCapabilities) {
    const history: JsonWritable = c.history.map((h) => ({ effect: h.effect, source: h.source, expiresAt: h.expiresAt ?? "", reason: h.reason, notes: h.notes, active: h.active, at: h.at }));
    return { effect: c.effect, source: c.source, expiresAt: c.expiresAt, reason: c.reason, notes: c.notes, active: c.active, history };
  }
}

/* ----------------------------------- FeatureOverride ------------------------------------ */

export interface OverrideRow {
  readonly id: string; readonly key: string; readonly tenantRef: string; readonly featureKey: string; readonly level: string;
  readonly effect: string; readonly expiresAt: Date | null; readonly note: string; readonly active: boolean; readonly version: number;
}

export class OverrideMapper {
  static toDomain(row: OverrideRow): MerchantFeatureOverride {
    return MerchantFeatureOverride.reconstitute(UniqueEntityId.from(row.id), { key: row.key, tenantRef: row.tenantRef, featureKey: row.featureKey, level: row.level as OverrideLevel, effect: row.effect as OverrideEffect, expiresAt: row.expiresAt, note: row.note, active: row.active, version: row.version });
  }
  static toRow(o: MerchantFeatureOverride, tenantId: string) {
    return { id: o.id.toString(), tenantId, version: 1, key: o.key, tenantRef: o.tenantRef, featureKey: o.featureKey, level: o.level, ...OverrideMapper.fields(o) };
  }
  static toUpdate(o: MerchantFeatureOverride) { return OverrideMapper.fields(o); }
  private static fields(o: MerchantFeatureOverride) {
    return { effect: o.effect, expiresAt: o.expiresAt, note: o.note, active: o.active };
  }
}

/* ------------------------------------- UsageCounter ------------------------------------- */

export interface UsageCounterRow {
  readonly id: string; readonly key: string; readonly tenantRef: string; readonly resource: string; readonly period: string;
  readonly current: number; readonly limit: number | null; readonly version: number;
}

export class UsageCounterMapper {
  static toDomain(row: UsageCounterRow): UsageCounter {
    return UsageCounter.reconstitute(UniqueEntityId.from(row.id), { key: row.key, tenantRef: row.tenantRef, resource: row.resource, period: row.period, current: row.current, limit: row.limit, version: row.version });
  }
  static toRow(c: UsageCounter, tenantId: string) {
    return { id: c.id.toString(), tenantId, version: 1, key: c.key, tenantRef: c.tenantRef, resource: c.resource, period: c.period, ...UsageCounterMapper.fields(c) };
  }
  static toUpdate(c: UsageCounter) { return UsageCounterMapper.fields(c); }
  private static fields(c: UsageCounter) {
    return { current: c.current, limit: c.limit };
  }
}

/* ---------------------------------------- Invoice -------------------------------------- */

export interface InvoiceRow {
  readonly id: string; readonly number: string; readonly tenantRef: string; readonly subscriptionRef: string; readonly currency: string;
  readonly lines: unknown; readonly status: string; readonly dueAt: Date | null; readonly paymentRef: string | null; readonly version: number;
}

export class InvoiceMapper {
  static toDomain(row: InvoiceRow): Invoice {
    const lines = toArray(row.lines).map((raw) => raw as InvoiceLine);
    return Invoice.reconstitute(UniqueEntityId.from(row.id), { number: row.number, tenantRef: row.tenantRef, subscriptionRef: row.subscriptionRef, currency: row.currency, lines, status: row.status as InvoiceStatus, dueAt: row.dueAt, paymentRef: row.paymentRef, version: row.version });
  }
  static toRow(i: Invoice, tenantId: string) {
    return { id: i.id.toString(), tenantId, version: 1, number: i.number, tenantRef: i.tenantRef, subscriptionRef: i.subscriptionRef, currency: i.currency, ...InvoiceMapper.fields(i) };
  }
  static toUpdate(i: Invoice) { return InvoiceMapper.fields(i); }
  private static fields(i: Invoice) {
    const lines: JsonWritable = i.lines.map((l) => ({ description: l.description, amountMinor: l.amountMinor }));
    return { lines, status: i.status, dueAt: i.dueAt, paymentRef: i.paymentRef };
  }
}

/* ---------------------------------------- Credit --------------------------------------- */

export interface CreditRow {
  readonly id: string; readonly key: string; readonly tenantRef: string; readonly resource: string; readonly amount: number;
  readonly remaining: number; readonly reason: string; readonly status: string; readonly expiresAt: Date | null; readonly version: number;
}

export class CreditMapper {
  static toDomain(row: CreditRow): Credit {
    return Credit.reconstitute(UniqueEntityId.from(row.id), { key: row.key, tenantRef: row.tenantRef, resource: row.resource, amount: row.amount, remaining: row.remaining, reason: row.reason, status: row.status as CreditStatus, expiresAt: row.expiresAt, version: row.version });
  }
  static toRow(c: Credit, tenantId: string) {
    return { id: c.id.toString(), tenantId, version: 1, key: c.key, tenantRef: c.tenantRef, resource: c.resource, amount: c.amount, ...CreditMapper.fields(c) };
  }
  static toUpdate(c: Credit) { return CreditMapper.fields(c); }
  private static fields(c: Credit) {
    return { remaining: c.remaining, reason: c.reason, status: c.status, expiresAt: c.expiresAt };
  }
}

// numberRecord kept for forward-compatible partial rows.
export { numberRecord };
