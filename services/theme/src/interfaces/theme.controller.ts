import type {
  AdvanceTheme,
  AdvanceThemeInput,
  CreateTheme,
  CreateThemeInput,
  OverrideTheme,
  OverrideThemeInput,
  RollbackTheme,
  RollbackThemeInput,
} from "../application/theme.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface ThemeControllerDeps {
  readonly createTheme: CreateTheme;
  readonly overrideTheme: OverrideTheme;
  readonly advanceTheme: AdvanceTheme;
  readonly rollbackTheme: RollbackTheme;
}

/** Framework-agnostic interface boundary for Theme System use-cases (no HTTP server). */
export class ThemeController {
  private readonly deps: ThemeControllerDeps;

  constructor(deps: ThemeControllerDeps) {
    this.deps = deps;
  }

  async createTheme(input: CreateThemeInput): Promise<ControllerResponse> {
    return present(await this.deps.createTheme.execute(input), 201);
  }
  async overrideTheme(input: OverrideThemeInput): Promise<ControllerResponse> {
    return present(await this.deps.overrideTheme.execute(input), 200);
  }
  async advanceTheme(input: AdvanceThemeInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceTheme.execute(input), 200);
  }
  async rollbackTheme(input: RollbackThemeInput): Promise<ControllerResponse> {
    return present(await this.deps.rollbackTheme.execute(input), 200);
  }
}
