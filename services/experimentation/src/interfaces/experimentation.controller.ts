import type {
  AdvanceExperiment,
  AdvanceExperimentInput,
  CreateExperiment,
  CreateExperimentInput,
  DeclareWinner,
  DeclareWinnerInput,
  RecordExperimentResult,
  RecordResultInput,
} from "../application/experiment.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface ExperimentationControllerDeps {
  readonly createExperiment: CreateExperiment;
  readonly advanceExperiment: AdvanceExperiment;
  readonly recordResult: RecordExperimentResult;
  readonly declareWinner: DeclareWinner;
}

/** Framework-agnostic interface boundary for experimentation use-cases (no HTTP server). */
export class ExperimentationController {
  private readonly deps: ExperimentationControllerDeps;

  constructor(deps: ExperimentationControllerDeps) {
    this.deps = deps;
  }

  async create(input: CreateExperimentInput): Promise<ControllerResponse> {
    return present(await this.deps.createExperiment.execute(input), 201);
  }

  async advance(input: AdvanceExperimentInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceExperiment.execute(input), 200);
  }

  async recordResult(input: RecordResultInput): Promise<ControllerResponse> {
    return present(await this.deps.recordResult.execute(input), 200);
  }

  async declareWinner(input: DeclareWinnerInput): Promise<ControllerResponse> {
    return present(await this.deps.declareWinner.execute(input), 200);
  }
}
