import type {
  CreateLocale,
  CreateLocaleInput,
  CreateTranslationSet,
  CreateTranslationSetInput,
  PublishTranslation,
  SetTranslation,
  SetTranslationInput,
  TranslationKeyInput,
} from "../application/localization.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface LocalizationControllerDeps {
  readonly createLocale: CreateLocale;
  readonly createTranslationSet: CreateTranslationSet;
  readonly setTranslation: SetTranslation;
  readonly publishTranslation: PublishTranslation;
}

/** Framework-agnostic interface boundary for localization use-cases (no HTTP server). */
export class LocalizationController {
  private readonly deps: LocalizationControllerDeps;

  constructor(deps: LocalizationControllerDeps) {
    this.deps = deps;
  }

  async createLocale(input: CreateLocaleInput): Promise<ControllerResponse> {
    return present(await this.deps.createLocale.execute(input), 201);
  }

  async createTranslationSet(input: CreateTranslationSetInput): Promise<ControllerResponse> {
    return present(await this.deps.createTranslationSet.execute(input), 201);
  }

  async setTranslation(input: SetTranslationInput): Promise<ControllerResponse> {
    return present(await this.deps.setTranslation.execute(input), 200);
  }

  async publishTranslation(input: TranslationKeyInput): Promise<ControllerResponse> {
    return present(await this.deps.publishTranslation.execute(input), 200);
  }
}
