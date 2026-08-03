import type {
  AdvanceTranslation,
  AdvanceTranslationInput,
  CreateTranslationSet,
  CreateTranslationSetInput,
  PublishTranslationSet,
  PublishTranslationSetInput,
  RegisterLocale,
  RegisterLocaleInput,
  SetFallbackChain,
  SetFallbackChainInput,
  UpdateLocale,
  LocaleActionInput,
  UpsertTranslation,
  UpsertTranslationInput,
} from "../application/localization.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface LocalizationControllerDeps {
  readonly registerLocale: RegisterLocale;
  readonly updateLocale: UpdateLocale;
  readonly createTranslationSet: CreateTranslationSet;
  readonly upsertTranslation: UpsertTranslation;
  readonly advanceTranslation: AdvanceTranslation;
  readonly setFallbackChain: SetFallbackChain;
  readonly publishTranslationSet: PublishTranslationSet;
}

/** Framework-agnostic interface boundary for Localization use-cases (no HTTP server). */
export class LocalizationController {
  private readonly deps: LocalizationControllerDeps;

  constructor(deps: LocalizationControllerDeps) {
    this.deps = deps;
  }

  async registerLocale(input: RegisterLocaleInput): Promise<ControllerResponse> {
    return present(await this.deps.registerLocale.execute(input), 201);
  }
  async updateLocale(input: LocaleActionInput): Promise<ControllerResponse> {
    return present(await this.deps.updateLocale.execute(input), 200);
  }
  async createTranslationSet(input: CreateTranslationSetInput): Promise<ControllerResponse> {
    return present(await this.deps.createTranslationSet.execute(input), 201);
  }
  async upsertTranslation(input: UpsertTranslationInput): Promise<ControllerResponse> {
    return present(await this.deps.upsertTranslation.execute(input), 200);
  }
  async advanceTranslation(input: AdvanceTranslationInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceTranslation.execute(input), 200);
  }
  async setFallbackChain(input: SetFallbackChainInput): Promise<ControllerResponse> {
    return present(await this.deps.setFallbackChain.execute(input), 200);
  }
  async publishTranslationSet(input: PublishTranslationSetInput): Promise<ControllerResponse> {
    return present(await this.deps.publishTranslationSet.execute(input), 200);
  }
}
