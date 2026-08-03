import type {
  AdvanceAccount,
  AdvanceAccountInput,
  EarnPoints,
  EarnPointsInput,
  OpenAccount,
  OpenAccountInput,
  RedeemReward,
  RedeemRewardInput,
  SpendPoints,
  SpendPointsInput,
} from "../application/loyalty.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface LoyaltyControllerDeps {
  readonly openAccount: OpenAccount;
  readonly earnPoints: EarnPoints;
  readonly spendPoints: SpendPoints;
  readonly redeemReward: RedeemReward;
  readonly advanceAccount: AdvanceAccount;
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
  async earn(input: EarnPointsInput): Promise<ControllerResponse> {
    return present(await this.deps.earnPoints.execute(input), 200);
  }
  async spend(input: SpendPointsInput): Promise<ControllerResponse> {
    return present(await this.deps.spendPoints.execute(input), 200);
  }
  async redeem(input: RedeemRewardInput): Promise<ControllerResponse> {
    return present(await this.deps.redeemReward.execute(input), 200);
  }
  async advance(input: AdvanceAccountInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceAccount.execute(input), 200);
  }
}
