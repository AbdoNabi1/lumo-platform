import type {
  AddRule,
  AddRuleInput,
  AdvanceFlag,
  AdvanceFlagInput,
  CreateFlag,
  CreateFlagInput,
  EvaluateFlag,
  EvaluateFlagInput,
  ListFeatureFlags,
  ListFeatureFlagsInput,
  SetEnvironment,
  SetEnvironmentInput,
} from "../application/feature-flag.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface FeatureFlagsControllerDeps {
  readonly createFlag: CreateFlag;
  readonly setEnvironment: SetEnvironment;
  readonly addRule: AddRule;
  readonly advanceFlag: AdvanceFlag;
  readonly evaluateFlag: EvaluateFlag;
  readonly listFeatureFlags: ListFeatureFlags;
}

/** Framework-agnostic interface boundary for feature-flag use-cases (no HTTP server). */
export class FeatureFlagsController {
  private readonly deps: FeatureFlagsControllerDeps;

  constructor(deps: FeatureFlagsControllerDeps) {
    this.deps = deps;
  }

  async create(input: CreateFlagInput): Promise<ControllerResponse> {
    return present(await this.deps.createFlag.execute(input), 201);
  }
  async setEnvironment(input: SetEnvironmentInput): Promise<ControllerResponse> {
    return present(await this.deps.setEnvironment.execute(input), 200);
  }
  async addRule(input: AddRuleInput): Promise<ControllerResponse> {
    return present(await this.deps.addRule.execute(input), 200);
  }
  async advance(input: AdvanceFlagInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceFlag.execute(input), 200);
  }
  async evaluate(input: EvaluateFlagInput): Promise<ControllerResponse> {
    return present(await this.deps.evaluateFlag.execute(input), 200);
  }
  async list(input: ListFeatureFlagsInput): Promise<ControllerResponse> {
    return present(await this.deps.listFeatureFlags.execute(input), 200);
  }
}
