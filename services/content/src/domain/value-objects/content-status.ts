import { ValueObject } from "@platform/domain";

/** The content-block lifecycle. Status is a closed set of internal states — never input. */
export type ContentStatusValue = "draft" | "review" | "published" | "archived";

/** Allowed lifecycle transitions (explicit + validated). */
const TRANSITIONS: Readonly<Record<ContentStatusValue, readonly ContentStatusValue[]>> = {
  draft: ["review", "published", "archived"],
  review: ["draft", "published", "archived"],
  published: ["draft", "archived"],
  archived: ["draft"],
};

export function canTransitionContent(from: ContentStatusValue, to: ContentStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface ContentStatusProps {
  readonly value: ContentStatusValue;
}

/** The lifecycle state of a content block. */
export class ContentStatus extends ValueObject<ContentStatusProps> {
  static draft(): ContentStatus {
    return new ContentStatus({ value: "draft" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: ContentStatusValue): ContentStatus {
    return new ContentStatus({ value });
  }

  get value(): ContentStatusValue {
    return this.props.value;
  }
}
