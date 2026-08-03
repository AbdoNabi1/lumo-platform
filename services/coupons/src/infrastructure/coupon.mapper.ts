import { UniqueEntityId } from "@platform/domain";
import { Coupon, type CouponScope, type CouponType } from "../domain/coupon";
import { CouponRedemption } from "../domain/coupon-redemption";
import { CouponCode } from "../domain/value-objects/coupon-code";
import { CouponStatus, type CouponStatusValue } from "../domain/value-objects/coupon-status";

export interface CouponRow {
  readonly id: string;
  readonly code: string;
  readonly promotionRef: string;
  readonly type: string;
  readonly scope: string;
  readonly customerRef: string | null;
  readonly usageLimit: number | null;
  readonly usageCount: number;
  readonly expiresAt: Date | null;
  readonly campaignRef: string | null;
  readonly status: string;
  readonly redemptions: unknown;
  readonly version: number;
}

interface StoredRedemption {
  readonly id: string;
  readonly customerRef: string;
  readonly orderRef?: string;
  readonly idempotencyKey: string;
  readonly redeemedAt: string;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Persistence ↔ aggregate mapping for {@link Coupon}. Mapping only — no I/O. */
export class CouponMapper {
  static toDomain(row: CouponRow): Coupon {
    const redemptions = toArray(row.redemptions).map((raw) => {
      const r = raw as StoredRedemption;
      return CouponRedemption.create(
        UniqueEntityId.from(r.id),
        r.customerRef,
        r.idempotencyKey,
        new Date(r.redeemedAt),
        r.orderRef,
      );
    });
    return Coupon.reconstitute(
      UniqueEntityId.from(row.id),
      {
        code: CouponCode.from(row.code),
        promotionRef: row.promotionRef,
        type: row.type as CouponType,
        scope: row.scope as CouponScope,
        customerRef: row.customerRef,
        usageLimit: row.usageLimit,
        usageCount: row.usageCount,
        expiresAt: row.expiresAt,
        campaignRef: row.campaignRef,
        status: CouponStatus.from(row.status as CouponStatusValue),
        version: row.version,
      },
      { redemptions },
    );
  }

  static toRow(coupon: Coupon, tenantId: string) {
    return {
      id: coupon.id.toString(),
      tenantId,
      version: 1,
      code: coupon.code.value,
      ...CouponMapper.fields(coupon),
    };
  }

  static toUpdate(coupon: Coupon) {
    return CouponMapper.fields(coupon);
  }

  private static fields(coupon: Coupon) {
    return {
      promotionRef: coupon.promotionRef,
      type: coupon.type,
      scope: coupon.scope,
      customerRef: coupon.customerRef,
      usageLimit: coupon.usageLimit,
      usageCount: coupon.usageCount,
      expiresAt: coupon.expiresAt,
      campaignRef: coupon.campaignRef,
      status: coupon.status.value,
      redemptions: coupon.redemptions.map((r) => ({
        id: r.id.toString(),
        customerRef: r.customerRef,
        ...(r.orderRef !== undefined ? { orderRef: r.orderRef } : {}),
        idempotencyKey: r.idempotencyKey,
        redeemedAt: r.redeemedAt.toISOString(),
      })),
    };
  }
}
