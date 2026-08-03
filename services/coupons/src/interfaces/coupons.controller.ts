import type {
  AdvanceCoupon,
  AdvanceCouponInput,
  IssueCoupon,
  IssueCouponInput,
  RedeemCoupon,
  RedeemCouponInput,
} from "../application/coupon.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface CouponsControllerDeps {
  readonly issueCoupon: IssueCoupon;
  readonly redeemCoupon: RedeemCoupon;
  readonly advanceCoupon: AdvanceCoupon;
}

/** Framework-agnostic interface boundary for coupons use-cases (no HTTP server). */
export class CouponsController {
  private readonly deps: CouponsControllerDeps;

  constructor(deps: CouponsControllerDeps) {
    this.deps = deps;
  }

  async issue(input: IssueCouponInput): Promise<ControllerResponse> {
    return present(await this.deps.issueCoupon.execute(input), 201);
  }
  async redeem(input: RedeemCouponInput): Promise<ControllerResponse> {
    return present(await this.deps.redeemCoupon.execute(input), 200);
  }
  async advance(input: AdvanceCouponInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceCoupon.execute(input), 200);
  }
}
