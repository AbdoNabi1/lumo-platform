export { wireLocalization } from "./composition";
export type { LocalizationWiringDeps, WiredLocalization } from "./composition";
export { LocalizationController } from "./interfaces/localization.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Locale } from "./domain/locale";
export type { TextDirection, LocaleStatus } from "./domain/locale";
export { TranslationSet } from "./domain/translation-set";
export { Translation } from "./domain/translation";
export { LocaleCode } from "./domain/value-objects/locale-code";
export type { TranslationStatusValue } from "./domain/value-objects/translation-status";
export type { LocaleRepository, TranslationSetRepository } from "./domain/repositories";
export { PrismaLocaleRepository, PrismaTranslationSetRepository } from "./infrastructure/prisma-repositories";
/** Canonical integration events Localization publishes (runtime-verified by `localizationModule`). */
export { LOCALIZATION_PUBLISHED_EVENTS } from "./infrastructure/localization-event-translator";
