import { Money, UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Charge } from "../domain/charge";
import { PaymentIntent } from "../domain/payment-intent";
import { Refund } from "../domain/refund";
import { PaymentStatus, type PaymentStatusValue } from "../domain/value-objects/payment-status";
import { PspToken } from "../domain/value-objects/psp-token";

export interface PaymentIntentRow {
  readonly id: string;
  readonly orderRef: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly status: string;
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

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) {
    throw new UnexpectedError(`Corrupt payments row: invalid ${what} (${result.error.message})`);
  }
  return result.value;
}

/** Persistence ↔ aggregate mapping for {@link PaymentIntent}. Mapping only — no I/O. */
export class PaymentIntentMapper {
  static toDomain(
    row: PaymentIntentRow,
    charges: readonly ChargeRow[],
    refunds: readonly RefundRow[],
  ): PaymentIntent {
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
    );
  }

  static toIntentRow(intent: PaymentIntent, tenantId: string) {
    return {
      id: intent.id.toString(),
      tenantId,
      orderRef: intent.orderRef,
      amountMinor: intent.amount.amountMinor,
      currency: intent.amount.currency,
      status: intent.status.value,
      version: 1,
    };
  }

  /** Full charge/refund history; insertion uses `skipDuplicates` (append-only, PK = entity id). */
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
