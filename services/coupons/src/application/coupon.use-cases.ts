import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import { Coupon, type CouponScope, type CouponType } from "../domain/coupon";
import type { CouponRepository } from "../domain/coupon-repository";
import { CouponCode } from "../domain/value-objects/coupon-code";
import type { PromotionsPort } from "./ports";

export interface CouponOutput {
  readonly couponId: string;
  readonly status: string;
}

export interface CouponDeps {
  readonly coupons: CouponRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface IssueCouponInput {
  readonly code: string;
  readonly promotionRef: string;
  readonly type: CouponType;
  readonly scope: CouponScope;
  readonly customerRef?: string;
  readonly usageLimit?: number;
  readonly expiresAt?: string;
  readonly campaignRef?: string;
}

/** Issues a coupon that authorizes a promotion. */
export class IssueCoupon implements UseCase<IssueCouponInput, CouponOutput, DomainError> {
  constructor(private readonly deps: CouponDeps) {}
  async execute(input: IssueCouponInput): Promise<Result<CouponOutput, DomainError>> {
    const code = CouponCode.create(input.code);
    if (!code.ok) return err(code.error);
    return this.deps.unitOfWork.run<Result<CouponOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.coupons.findByCode(code.value.value, tx);
      if (existing !== null)
        return err(new BusinessRuleError("A coupon with this code already exists"));
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let coupon: Coupon;
      try {
        coupon = Coupon.issue(
          id,
          {
            code: code.value,
            promotionRef: input.promotionRef,
            type: input.type,
            scope: input.scope,
            ...(input.customerRef !== undefined ? { customerRef: input.customerRef } : {}),
            ...(input.usageLimit !== undefined ? { usageLimit: input.usageLimit } : {}),
            ...(input.expiresAt !== undefined ? { expiresAt: new Date(input.expiresAt) } : {}),
            ...(input.campaignRef !== undefined ? { campaignRef: input.campaignRef } : {}),
          },
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.coupons.save(coupon, tx);
      return ok({ couponId: id.toString(), status: coupon.status.value });
    });
  }
}

export interface RedeemCouponDeps extends CouponDeps {
  readonly promotions: PromotionsPort;
}
export interface RedeemCouponInput {
  readonly code: string;
  readonly customerRef: string;
  readonly idempotencyKey: string;
  readonly orderRef?: string;
}
export interface RedeemCouponOutput extends CouponOutput {
  readonly redeemed: boolean;
  readonly promotionRef: string;
}

/**
 * Redeems a coupon by code — verifying (through the Promotions port) that the authorized promotion is active,
 * then recording the redemption. **Idempotent**: a repeat with the same `idempotencyKey` is a no-op success.
 * Coupons authorize; they compute no discount.
 */
export class RedeemCoupon implements UseCase<RedeemCouponInput, RedeemCouponOutput, DomainError> {
  constructor(private readonly deps: RedeemCouponDeps) {}
  async execute(input: RedeemCouponInput): Promise<Result<RedeemCouponOutput, DomainError>> {
    const code = CouponCode.create(input.code);
    if (!code.ok) return err(code.error);

    const found = await this.deps.coupons.findByCode(code.value.value);
    if (found === null) return err(new NotFoundError("Coupon not found"));
    const alreadyCounted = found.redemptions.some((r) => r.idempotencyKey === input.idempotencyKey);
    if (!alreadyCounted) {
      const { active } = await this.deps.promotions.isActive(found.promotionRef);
      if (!active) return err(new BusinessRuleError("The coupon's promotion is not active"));
    }

    return this.deps.unitOfWork.run<Result<RedeemCouponOutput, DomainError>>(async (tx) => {
      const coupon = await this.deps.coupons.findByCode(code.value.value, tx);
      if (coupon === null) return err(new NotFoundError("Coupon not found"));
      let redeemed: boolean;
      try {
        redeemed = coupon.redeem(
          input.customerRef,
          input.idempotencyKey,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
          input.orderRef,
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.coupons.save(coupon, tx);
      return ok({
        couponId: coupon.id.toString(),
        status: coupon.status.value,
        redeemed,
        promotionRef: coupon.promotionRef,
      });
    });
  }
}

export interface CouponRef {
  readonly couponId: string;
}
export interface AdvanceCouponInput extends CouponRef {
  readonly to: string;
}

/** Advances a coupon lifecycle (disable / enable / expire). */
export class AdvanceCoupon implements UseCase<AdvanceCouponInput, CouponOutput, DomainError> {
  constructor(private readonly deps: CouponDeps) {}
  async execute(input: AdvanceCouponInput): Promise<Result<CouponOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<CouponOutput, DomainError>>(async (tx) => {
      const coupon = await this.deps.coupons.findById(input.couponId, tx);
      if (coupon === null) return err(new NotFoundError("Coupon not found"));
      try {
        const eventId = this.deps.idGenerator.generate();
        const now = this.deps.clock.now();
        if (input.to === "disabled") coupon.disable(eventId, now);
        else if (input.to === "active") coupon.enable(eventId, now);
        else if (input.to === "expired") coupon.expire(eventId, now);
        else throw new BusinessRuleError(`"${input.to}" is not a permitted coupon advance target`);
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.coupons.save(coupon, tx);
      return ok({ couponId: coupon.id.toString(), status: coupon.status.value });
    });
  }
}

export interface LookupCouponByCodeInput {
  readonly code: string;
  readonly customerRef?: string;
}
export interface LookupCouponByCodeOutput {
  readonly valid: boolean;
  readonly promotionRef?: string;
  readonly reason?: string;
}

export interface LookupCouponByCodeDeps {
  readonly coupons: CouponRepository;
  readonly clock: Clock;
}

/**
 * Pure read — resolves a code to the promotion it authorizes, using the SAME eligibility rule
 * {@link Coupon.checkEligibility} enforces on redemption. No mutation, no redemption recorded,
 * no idempotency key required — this is "would a redemption succeed right now", not a redemption.
 */
export class LookupCouponByCode implements UseCase<
  LookupCouponByCodeInput,
  LookupCouponByCodeOutput,
  DomainError
> {
  constructor(private readonly deps: LookupCouponByCodeDeps) {}
  async execute(
    input: LookupCouponByCodeInput,
  ): Promise<Result<LookupCouponByCodeOutput, DomainError>> {
    const code = CouponCode.create(input.code);
    if (!code.ok) return err(code.error);
    const coupon = await this.deps.coupons.findByCode(code.value.value);
    if (coupon === null) return err(new NotFoundError("Coupon not found"));
    const eligibility = coupon.checkEligibility(this.deps.clock.now(), input.customerRef);
    if (!eligibility.eligible) return ok({ valid: false, reason: eligibility.reason });
    return ok({ valid: true, promotionRef: coupon.promotionRef });
  }
}
