import type {
  AdvanceContentBlock,
  AdvanceContentBlockInput,
  CreateContentBlock,
  CreateContentBlockInput,
  EditContentBlock,
  EditContentBlockInput,
  LocalizeContentBlock,
  LocalizeContentBlockInput,
  RollbackContentBlock,
  RollbackContentBlockInput,
  ScheduleContentBlock,
  ScheduleContentBlockInput,
} from "../application/content.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface ContentControllerDeps {
  readonly createContentBlock: CreateContentBlock;
  readonly editContentBlock: EditContentBlock;
  readonly advanceContentBlock: AdvanceContentBlock;
  readonly scheduleContentBlock: ScheduleContentBlock;
  readonly localizeContentBlock: LocalizeContentBlock;
  readonly rollbackContentBlock: RollbackContentBlock;
}

/** Framework-agnostic interface boundary for Content use-cases (no HTTP server). */
export class ContentController {
  private readonly deps: ContentControllerDeps;

  constructor(deps: ContentControllerDeps) {
    this.deps = deps;
  }

  async createContentBlock(input: CreateContentBlockInput): Promise<ControllerResponse> {
    return present(await this.deps.createContentBlock.execute(input), 201);
  }
  async editContentBlock(input: EditContentBlockInput): Promise<ControllerResponse> {
    return present(await this.deps.editContentBlock.execute(input), 200);
  }
  async advanceContentBlock(input: AdvanceContentBlockInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceContentBlock.execute(input), 200);
  }
  async scheduleContentBlock(input: ScheduleContentBlockInput): Promise<ControllerResponse> {
    return present(await this.deps.scheduleContentBlock.execute(input), 200);
  }
  async localizeContentBlock(input: LocalizeContentBlockInput): Promise<ControllerResponse> {
    return present(await this.deps.localizeContentBlock.execute(input), 200);
  }
  async rollbackContentBlock(input: RollbackContentBlockInput): Promise<ControllerResponse> {
    return present(await this.deps.rollbackContentBlock.execute(input), 200);
  }
}
