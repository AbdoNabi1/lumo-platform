import type {
  AdvancePage,
  AdvancePageInput,
  ArchiveTemplate,
  CreatePage,
  CreatePageInput,
  CreateTemplate,
  CreateTemplateInput,
  TemplateIdInput,
} from "../application/pages.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface PagesControllerDeps {
  readonly createPage: CreatePage;
  readonly advancePage: AdvancePage;
  readonly createTemplate: CreateTemplate;
  readonly archiveTemplate: ArchiveTemplate;
}

/** Framework-agnostic interface boundary for pages use-cases (no HTTP server). */
export class PagesController {
  private readonly deps: PagesControllerDeps;

  constructor(deps: PagesControllerDeps) {
    this.deps = deps;
  }

  async createPage(input: CreatePageInput): Promise<ControllerResponse> {
    return present(await this.deps.createPage.execute(input), 201);
  }

  async advancePage(input: AdvancePageInput): Promise<ControllerResponse> {
    return present(await this.deps.advancePage.execute(input), 200);
  }

  async createTemplate(input: CreateTemplateInput): Promise<ControllerResponse> {
    return present(await this.deps.createTemplate.execute(input), 201);
  }

  async archiveTemplate(input: TemplateIdInput): Promise<ControllerResponse> {
    return present(await this.deps.archiveTemplate.execute(input), 200);
  }
}
