import type {
  AdvanceComponentDefinition,
  AdvanceComponentDefinitionInput,
  CreateComponentDefinition,
  CreateComponentDefinitionInput,
} from "../application/components.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface ComponentsControllerDeps {
  readonly createComponentDefinition: CreateComponentDefinition;
  readonly advanceComponentDefinition: AdvanceComponentDefinition;
}

/** Framework-agnostic interface boundary for components use-cases (no HTTP server). */
export class ComponentsController {
  private readonly deps: ComponentsControllerDeps;

  constructor(deps: ComponentsControllerDeps) {
    this.deps = deps;
  }

  async create(input: CreateComponentDefinitionInput): Promise<ControllerResponse> {
    return present(await this.deps.createComponentDefinition.execute(input), 201);
  }

  async advance(input: AdvanceComponentDefinitionInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceComponentDefinition.execute(input), 200);
  }
}
