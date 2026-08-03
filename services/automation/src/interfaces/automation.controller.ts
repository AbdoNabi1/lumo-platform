import type {
  AdvanceWorkflow,
  AdvanceWorkflowInput,
  CreateWorkflow,
  CreateWorkflowInput,
  RunWorkflow,
  RunWorkflowInput,
} from "../application/automation.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface AutomationControllerDeps {
  readonly createWorkflow: CreateWorkflow;
  readonly advanceWorkflow: AdvanceWorkflow;
  readonly runWorkflow: RunWorkflow;
}

/** Framework-agnostic interface boundary for automation use-cases (no HTTP server). */
export class AutomationController {
  private readonly deps: AutomationControllerDeps;

  constructor(deps: AutomationControllerDeps) {
    this.deps = deps;
  }

  async create(input: CreateWorkflowInput): Promise<ControllerResponse> {
    return present(await this.deps.createWorkflow.execute(input), 201);
  }
  async advance(input: AdvanceWorkflowInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceWorkflow.execute(input), 200);
  }
  async run(input: RunWorkflowInput): Promise<ControllerResponse> {
    return present(await this.deps.runWorkflow.execute(input), 200);
  }
}
