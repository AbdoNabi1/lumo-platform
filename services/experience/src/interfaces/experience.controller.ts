import type {
  AdvanceExperience,
  AdvanceExperienceInput,
  CreateExperience,
  CreateExperienceInput,
  EditCanvas,
  EditCanvasInput,
  RollbackExperience,
  RollbackExperienceInput,
  ScheduleExperience,
  ScheduleExperienceInput,
} from "../application/experience.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface ExperienceControllerDeps {
  readonly createExperience: CreateExperience;
  readonly editCanvas: EditCanvas;
  readonly advanceExperience: AdvanceExperience;
  readonly scheduleExperience: ScheduleExperience;
  readonly rollbackExperience: RollbackExperience;
}

/** Framework-agnostic interface boundary for Experience Builder use-cases (no HTTP server). */
export class ExperienceController {
  private readonly deps: ExperienceControllerDeps;

  constructor(deps: ExperienceControllerDeps) {
    this.deps = deps;
  }

  async createExperience(input: CreateExperienceInput): Promise<ControllerResponse> {
    return present(await this.deps.createExperience.execute(input), 201);
  }
  async editCanvas(input: EditCanvasInput): Promise<ControllerResponse> {
    return present(await this.deps.editCanvas.execute(input), 200);
  }
  async advanceExperience(input: AdvanceExperienceInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceExperience.execute(input), 200);
  }
  async scheduleExperience(input: ScheduleExperienceInput): Promise<ControllerResponse> {
    return present(await this.deps.scheduleExperience.execute(input), 200);
  }
  async rollbackExperience(input: RollbackExperienceInput): Promise<ControllerResponse> {
    return present(await this.deps.rollbackExperience.execute(input), 200);
  }
}
