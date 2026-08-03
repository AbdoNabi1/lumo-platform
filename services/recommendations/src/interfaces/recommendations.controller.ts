import type {
  AdvanceModel,
  AdvanceModelInput,
  ClearSet,
  ClearSetInput,
  CreateModel,
  CreateModelInput,
  GenerateSet,
  GenerateSetInput,
} from "../application/recommendation.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface RecommendationsControllerDeps {
  readonly createModel: CreateModel;
  readonly advanceModel: AdvanceModel;
  readonly generateSet: GenerateSet;
  readonly clearSet: ClearSet;
}

/** Framework-agnostic interface boundary for recommendations use-cases (no HTTP server). */
export class RecommendationsController {
  private readonly deps: RecommendationsControllerDeps;

  constructor(deps: RecommendationsControllerDeps) {
    this.deps = deps;
  }

  async create(input: CreateModelInput): Promise<ControllerResponse> {
    return present(await this.deps.createModel.execute(input), 201);
  }
  async advance(input: AdvanceModelInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceModel.execute(input), 200);
  }
  async generate(input: GenerateSetInput): Promise<ControllerResponse> {
    return present(await this.deps.generateSet.execute(input), 200);
  }
  async clear(input: ClearSetInput): Promise<ControllerResponse> {
    return present(await this.deps.clearSet.execute(input), 200);
  }
}
