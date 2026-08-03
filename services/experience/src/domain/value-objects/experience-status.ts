import { ValueObject } from "@platform/domain";

/** The experience lifecycle. Closed set of internal states — never input. */
export type ExperienceStatusValue = "draft" | "preview" | "published" | "archived";

const TRANSITIONS: Readonly<Record<ExperienceStatusValue, readonly ExperienceStatusValue[]>> = {
  draft: ["preview", "published", "archived"],
  preview: ["draft", "published", "archived"],
  published: ["draft", "archived"],
  archived: ["draft"],
};

export function canTransitionExperience(from: ExperienceStatusValue, to: ExperienceStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface ExperienceStatusProps {
  readonly value: ExperienceStatusValue;
}

/** The lifecycle state of an experience. */
export class ExperienceStatus extends ValueObject<ExperienceStatusProps> {
  static draft(): ExperienceStatus {
    return new ExperienceStatus({ value: "draft" });
  }

  static from(value: ExperienceStatusValue): ExperienceStatus {
    return new ExperienceStatus({ value });
  }

  get value(): ExperienceStatusValue {
    return this.props.value;
  }
}
