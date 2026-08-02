import type {
  AdvanceExperience,
  AdvanceExperienceInput,
  CreateExperience,
  CreateExperienceInput,
  UpdateCanvas,
  UpdateCanvasInput,
} from "../application/experience.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface ExperienceControllerDeps {
  readonly createExperience: CreateExperience;
  readonly advanceExperience: AdvanceExperience;
  readonly updateCanvas: UpdateCanvas;
}

/** Framework-agnostic interface boundary for experience use-cases (no HTTP server). */
export class ExperienceController {
  private readonly deps: ExperienceControllerDeps;

  constructor(deps: ExperienceControllerDeps) {
    this.deps = deps;
  }

  async create(input: CreateExperienceInput): Promise<ControllerResponse> {
    return present(await this.deps.createExperience.execute(input), 201);
  }

  async advance(input: AdvanceExperienceInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceExperience.execute(input), 200);
  }

  async updateCanvas(input: UpdateCanvasInput): Promise<ControllerResponse> {
    return present(await this.deps.updateCanvas.execute(input), 200);
  }
}
