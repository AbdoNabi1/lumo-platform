import type { CreatePromotion, CreatePromotionInput } from "../application/promotion.use-cases";
import type {
  AdvancePromotion,
  AdvancePromotionInput,
  ApplyPromotion,
  CheckPromotionActive,
  EvaluatePromotion,
  EvaluatePromotionInput,
  PromotionRef,
  SchedulePromotion,
  SchedulePromotionInput,
} from "../application/promotion.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface PromotionsControllerDeps {
  readonly createPromotion: CreatePromotion;
  readonly schedulePromotion: SchedulePromotion;
  readonly advancePromotion: AdvancePromotion;
  readonly applyPromotion: ApplyPromotion;
  readonly evaluatePromotion: EvaluatePromotion;
  readonly checkPromotionActive: CheckPromotionActive;
}

/** Framework-agnostic interface boundary for promotions use-cases (no HTTP server). */
export class PromotionsController {
  private readonly deps: PromotionsControllerDeps;

  constructor(deps: PromotionsControllerDeps) {
    this.deps = deps;
  }

  async create(input: CreatePromotionInput): Promise<ControllerResponse> {
    return present(await this.deps.createPromotion.execute(input), 201);
  }
  async schedule(input: SchedulePromotionInput): Promise<ControllerResponse> {
    return present(await this.deps.schedulePromotion.execute(input), 200);
  }
  async advance(input: AdvancePromotionInput): Promise<ControllerResponse> {
    return present(await this.deps.advancePromotion.execute(input), 200);
  }
  async apply(input: PromotionRef): Promise<ControllerResponse> {
    return present(await this.deps.applyPromotion.execute(input), 200);
  }
  async evaluate(input: EvaluatePromotionInput): Promise<ControllerResponse> {
    return present(await this.deps.evaluatePromotion.execute(input), 200);
  }
  /** The single fact a referencing context (e.g. Coupons) is entitled to ask: is this promotion active? */
  async checkActive(input: PromotionRef): Promise<ControllerResponse> {
    return present(await this.deps.checkPromotionActive.execute(input), 200);
  }
}
