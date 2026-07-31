import type {
  AdvanceAccount,
  AdvanceAccountInput,
  CompleteReferral,
  CompleteReferralInput,
  EarnPoints,
  LedgerInput,
  OpenAccount,
  OpenAccountInput,
  RecordCashback,
  RedeemReward,
  RedeemRewardInput,
  SpendPoints,
} from "../application/loyalty.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface LoyaltyControllerDeps {
  readonly openAccount: OpenAccount;
  readonly advanceAccount: AdvanceAccount;
  readonly earnPoints: EarnPoints;
  readonly spendPoints: SpendPoints;
  readonly recordCashback: RecordCashback;
  readonly redeemReward: RedeemReward;
  readonly completeReferral: CompleteReferral;
}

/** Framework-agnostic interface boundary for loyalty use-cases (no HTTP server). */
export class LoyaltyController {
  private readonly deps: LoyaltyControllerDeps;

  constructor(deps: LoyaltyControllerDeps) {
    this.deps = deps;
  }

  async open(input: OpenAccountInput): Promise<ControllerResponse> {
    return present(await this.deps.openAccount.execute(input), 201);
  }

  async advance(input: AdvanceAccountInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceAccount.execute(input), 200);
  }

  async earn(input: LedgerInput): Promise<ControllerResponse> {
    return present(await this.deps.earnPoints.execute(input), 200);
  }

  async spend(input: LedgerInput): Promise<ControllerResponse> {
    return present(await this.deps.spendPoints.execute(input), 200);
  }

  async cashback(input: LedgerInput): Promise<ControllerResponse> {
    return present(await this.deps.recordCashback.execute(input), 200);
  }

  async redeem(input: RedeemRewardInput): Promise<ControllerResponse> {
    return present(await this.deps.redeemReward.execute(input), 200);
  }

  async referral(input: CompleteReferralInput): Promise<ControllerResponse> {
    return present(await this.deps.completeReferral.execute(input), 200);
  }
}
