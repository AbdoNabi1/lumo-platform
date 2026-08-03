import { Entity, type UniqueEntityId } from "@platform/domain";
import { TranslationStatus, canTransitionTranslation, type TranslationStatusValue } from "./value-objects/translation-status";

interface TranslationProps {
  /** Dotted content path within the set, e.g. `home.hero.title`. */
  readonly path: string;
  /** Reference to a Locale code (no FK across aggregates). */
  readonly localeRef: string;
  value: string;
  status: TranslationStatus;
}

/** A single translation entry (path × locale × value) within a translation set, with its own review lifecycle. */
export class Translation extends Entity<TranslationProps> {
  static create(id: UniqueEntityId, path: string, localeRef: string, value: string): Translation {
    return new Translation({ path, localeRef, value, status: TranslationStatus.draft() }, id);
  }

  static reconstitute(id: UniqueEntityId, props: { readonly path: string; readonly localeRef: string; readonly value: string; readonly status: TranslationStatusValue }): Translation {
    return new Translation({ path: props.path, localeRef: props.localeRef, value: props.value, status: TranslationStatus.from(props.status) }, id);
  }

  /** Replaces the value; a changed value resets an already-published/reviewed entry back to `translated`. */
  setValue(value: string): void {
    this.props.value = value;
    if (this.props.status.value !== "draft") this.props.status = TranslationStatus.from("translated");
  }

  advance(to: TranslationStatusValue): boolean {
    if (!canTransitionTranslation(this.props.status.value, to)) return false;
    this.props.status = TranslationStatus.from(to);
    return true;
  }

  get path(): string { return this.props.path; }
  get localeRef(): string { return this.props.localeRef; }
  get value(): string { return this.props.value; }
  get status(): TranslationStatus { return this.props.status; }
}
