import type {
  AdvanceComponent,
  AdvanceComponentInput,
  DefineComponent,
  DefineComponentInput,
  ReviseComponent,
  ReviseComponentInput,
} from "../application/components.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface ComponentsControllerDeps {
  readonly defineComponent: DefineComponent;
  readonly reviseComponent: ReviseComponent;
  readonly advanceComponent: AdvanceComponent;
}

/** Framework-agnostic interface boundary for Component Library use-cases (no HTTP server). */
export class ComponentsController {
  private readonly deps: ComponentsControllerDeps;

  constructor(deps: ComponentsControllerDeps) {
    this.deps = deps;
  }

  async defineComponent(input: DefineComponentInput): Promise<ControllerResponse> {
    return present(await this.deps.defineComponent.execute(input), 201);
  }
  async reviseComponent(input: ReviseComponentInput): Promise<ControllerResponse> {
    return present(await this.deps.reviseComponent.execute(input), 200);
  }
  async advanceComponent(input: AdvanceComponentInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceComponent.execute(input), 200);
  }
}
