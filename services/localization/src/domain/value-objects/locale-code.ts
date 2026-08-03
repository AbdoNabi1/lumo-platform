import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

const LOCALE_PATTERN = /^[a-z]{2}(-[A-Z]{2})?$/;

interface LocaleCodeProps {
  readonly value: string;
}

/** A BCP-47-ish locale code (`en` or `en-US`). Closed, validated format. */
export class LocaleCode extends ValueObject<LocaleCodeProps> {
  static create(value: string): Result<LocaleCode, ValidationError> {
    const trimmed = value.trim();
    if (!LOCALE_PATTERN.test(trimmed)) return err(new ValidationError("Invalid locale", [{ field: "code", message: `"${value}" is not a valid locale code` }]));
    return ok(new LocaleCode({ value: trimmed }));
  }

  static from(value: string): LocaleCode {
    return new LocaleCode({ value });
  }

  get value(): string { return this.props.value; }
}
