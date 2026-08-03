import type {
  AdvancePage,
  AdvancePageInput,
  ConfigurePage,
  ConfigurePageInput,
  CreatePage,
  CreatePageInput,
  CreateTemplate,
  CreateTemplateInput,
} from "../application/pages.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface PagesControllerDeps {
  readonly createPage: CreatePage;
  readonly configurePage: ConfigurePage;
  readonly advancePage: AdvancePage;
  readonly createTemplate: CreateTemplate;
}

/** Framework-agnostic interface boundary for Dynamic Pages use-cases (no HTTP server). */
export class PagesController {
  private readonly deps: PagesControllerDeps;

  constructor(deps: PagesControllerDeps) {
    this.deps = deps;
  }

  async createPage(input: CreatePageInput): Promise<ControllerResponse> {
    return present(await this.deps.createPage.execute(input), 201);
  }
  async configurePage(input: ConfigurePageInput): Promise<ControllerResponse> {
    return present(await this.deps.configurePage.execute(input), 200);
  }
  async advancePage(input: AdvancePageInput): Promise<ControllerResponse> {
    return present(await this.deps.advancePage.execute(input), 200);
  }
  async createTemplate(input: CreateTemplateInput): Promise<ControllerResponse> {
    return present(await this.deps.createTemplate.execute(input), 201);
  }
}
