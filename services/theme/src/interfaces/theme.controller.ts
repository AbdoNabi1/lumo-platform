import type {
  AdvanceTheme,
  AdvanceThemeInput,
  CreateTheme,
  CreateThemeInput,
  UpdateThemeVariables,
  UpdateThemeVariablesInput,
} from "../application/theme.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface ThemeControllerDeps {
  readonly createTheme: CreateTheme;
  readonly advanceTheme: AdvanceTheme;
  readonly updateThemeVariables: UpdateThemeVariables;
}

/** Framework-agnostic interface boundary for theme use-cases (no HTTP server). */
export class ThemeController {
  private readonly deps: ThemeControllerDeps;

  constructor(deps: ThemeControllerDeps) {
    this.deps = deps;
  }

  async create(input: CreateThemeInput): Promise<ControllerResponse> {
    return present(await this.deps.createTheme.execute(input), 201);
  }

  async advance(input: AdvanceThemeInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceTheme.execute(input), 200);
  }

  async updateVariables(input: UpdateThemeVariablesInput): Promise<ControllerResponse> {
    return present(await this.deps.updateThemeVariables.execute(input), 200);
  }
}
