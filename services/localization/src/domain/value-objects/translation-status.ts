import { ValueObject } from "@platform/domain";

/** The lifecycle of a single translation entry. Closed set of internal states — never input. */
export type TranslationStatusValue = "draft" | "translated" | "reviewed" | "published";

const TRANSITIONS: Readonly<Record<TranslationStatusValue, readonly TranslationStatusValue[]>> = {
  draft: ["translated"],
  translated: ["reviewed", "draft"],
  reviewed: ["published", "draft"],
  published: ["draft"],
};

export function canTransitionTranslation(from: TranslationStatusValue, to: TranslationStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface TranslationStatusProps {
  readonly value: TranslationStatusValue;
}

/** The state of a translation entry within a translation set. */
export class TranslationStatus extends ValueObject<TranslationStatusProps> {
  static draft(): TranslationStatus {
    return new TranslationStatus({ value: "draft" });
  }

  static from(value: TranslationStatusValue): TranslationStatus {
    return new TranslationStatus({ value });
  }

  get value(): TranslationStatusValue { return this.props.value; }
}
