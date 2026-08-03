import { Money, UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Charge } from "../domain/charge";
import { PaymentAttempt, type PaymentAttemptKind } from "../domain/payment-attempt";
import { PaymentIntent } from "../domain/payment-intent";
import { Refund } from "../domain/refund";
import { PaymentStatus, type PaymentStatusValue } from "../domain/value-objects/payment-status";
import { PaymentMethod, PspReference } from "../domain/value-objects/payment-references";
import { PspToken } from "../domain/value-objects/psp-token";

export interface PaymentIntentRow {
  readonly id: string;
  readonly orderRef: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly status: string;
  readonly pspReference: unknown;
  readonly paymentMethod: unknown;
  readonly authorizedAmountMinor: number | null;
  readonly attempts: unknown;
  readonly version: number;
}
export interface ChargeRow {
  readonly id: string;
  readonly pspToken: string;
  readonly amountMinor: number;
  readonly occurredAt: Date;
}
export interface RefundRow {
  readonly id: string;
  readonly amountMinor: number;
  readonly occurredAt: Date;
}

interface StoredAttempt {
  readonly id: string;
  readonly kind: string;
  readonly status: string;
  readonly occurredAt: string;
}

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) {
    throw new UnexpectedError(`Corrupt payments row: invalid ${what} (${result.error.message})`);
  }
  return result.value;
}

function present(value: unknown, key: string): Record<string, unknown> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value) || !(key in value))
    return null;
  return value as Record<string, unknown>;
}

/** Persistence ↔ aggregate mapping for {@link PaymentIntent}. Mapping only — no I/O. */
export class PaymentIntentMapper {
  static toDomain(
    row: PaymentIntentRow,
    charges: readonly ChargeRow[],
    refunds: readonly RefundRow[],
  ): PaymentIntent {
    const psp = present(row.pspReference, "providerIntentId");
    const method = present(row.paymentMethod, "token");
    const attempts = (Array.isArray(row.attempts) ? (row.attempts as StoredAttempt[]) : []).map(
      (a) =>
        PaymentAttempt.create(
          UniqueEntityId.from(a.id),
          a.kind as PaymentAttemptKind,
          a.status,
          new Date(a.occurredAt),
        ),
    );
    return PaymentIntent.reconstitute(
      UniqueEntityId.from(row.id),
      row.orderRef,
      must(Money.create(row.amountMinor, row.currency), "intent amount"),
      PaymentStatus.from(row.status as PaymentStatusValue),
      charges.map((c) =>
        Charge.create(
          UniqueEntityId.from(c.id),
          must(Money.create(c.amountMinor, row.currency), "charge amount"),
          must(PspToken.create(c.pspToken), "psp token"),
          c.occurredAt,
        ),
      ),
      refunds.map((r) =>
        Refund.create(
          UniqueEntityId.from(r.id),
          must(Money.create(r.amountMinor, row.currency), "refund amount"),
          r.occurredAt,
        ),
      ),
      row.version,
      {
        ...(psp
          ? {
              pspReference: PspReference.from({
                provider: String(psp["provider"]),
                providerIntentId: String(psp["providerIntentId"]),
              }),
            }
          : {}),
        ...(method
          ? {
              paymentMethod: PaymentMethod.from({
                type: String(method["type"]),
                token: String(method["token"]),
              }),
            }
          : {}),
        ...(row.authorizedAmountMinor !== null
          ? { authorizedAmountMinor: row.authorizedAmountMinor }
          : {}),
        attempts,
      },
    );
  }

  static toIntentRow(intent: PaymentIntent, tenantId: string) {
    return {
      id: intent.id.toString(),
      tenantId,
      version: 1,
      ...PaymentIntentMapper.fields(intent),
    };
  }

  /** Mutable state written on the optimistic-locking update path. */
  static toIntentUpdate(intent: PaymentIntent) {
    return PaymentIntentMapper.fields(intent);
  }

  private static fields(intent: PaymentIntent) {
    const psp = intent.pspReference;
    const method = intent.paymentMethod;
    return {
      orderRef: intent.orderRef,
      amountMinor: intent.amount.amountMinor,
      currency: intent.amount.currency,
      status: intent.status.value,
      pspReference:
        psp === null ? {} : { provider: psp.provider, providerIntentId: psp.providerIntentId },
      paymentMethod: method === null ? {} : { type: method.type, token: method.token },
      authorizedAmountMinor: intent.authorizedAmountMinor,
      attempts: intent.attempts.map((a) => ({
        id: a.id.toString(),
        kind: a.kind,
        status: a.status,
        occurredAt: a.occurredAt.toISOString(),
      })),
    };
  }

  static toChargeRows(intent: PaymentIntent, tenantId: string) {
    return intent.charges.map((c) => ({
      id: c.id.toString(),
      tenantId,
      intentId: intent.id.toString(),
      pspToken: c.pspToken.value,
      amountMinor: c.amount.amountMinor,
      occurredAt: c.occurredAt,
    }));
  }

  static toRefundRows(intent: PaymentIntent, tenantId: string) {
    return intent.refunds.map((r) => ({
      id: r.id.toString(),
      tenantId,
      intentId: intent.id.toString(),
      amountMinor: r.amount.amountMinor,
      occurredAt: r.occurredAt,
    }));
  }
}
