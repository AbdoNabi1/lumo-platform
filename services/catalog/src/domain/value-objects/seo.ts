import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

export interface SeoInput {
  readonly title?: string;
  readonly description?: string;
  readonly canonicalUrl?: string;
}

interface SeoProps {
  readonly title?: string;
  readonly description?: string;
  readonly canonicalUrl?: string;
}

const TITLE_MAX = 70;
const DESCRIPTION_MAX = 320;

/**
 * Search-engine metadata for a catalog entity (Sprint 1). All fields optional; when present they
 * are length-bounded. An empty input yields empty (but valid) SEO — the entity simply has no
 * overrides and the storefront falls back to name/slug.
 */
export class Seo extends ValueObject<SeoProps> {
  static empty(): Seo {
    return new Seo({});
  }

  static create(input: SeoInput): Result<Seo, ValidationError> {
    const issues: { field: string; message: string }[] = [];
    const title = input.title?.trim();
    const description = input.description?.trim();
    const canonicalUrl = input.canonicalUrl?.trim();
    if (title !== undefined && title.length > TITLE_MAX) {
      issues.push({ field: "seo.title", message: `must be at most ${TITLE_MAX} characters` });
    }
    if (description !== undefined && description.length > DESCRIPTION_MAX) {
      issues.push({
        field: "seo.description",
        message: `must be at most ${DESCRIPTION_MAX} characters`,
      });
    }
    if (canonicalUrl !== undefined && canonicalUrl.length > 0 && !isHttpUrl(canonicalUrl)) {
      issues.push({ field: "seo.canonicalUrl", message: "must be an http(s) URL" });
    }
    if (issues.length > 0) {
      return err(new ValidationError("Invalid SEO metadata", issues));
    }
    return ok(
      new Seo({
        title: emptyToUndefined(title),
        description: emptyToUndefined(description),
        canonicalUrl: emptyToUndefined(canonicalUrl),
      }),
    );
  }

  /** Rehydrates persisted SEO (infrastructure trusts stored data; G-12). */
  static from(props: SeoProps): Seo {
    return new Seo({ ...props });
  }

  get title(): string | undefined {
    return this.props.title;
  }

  get description(): string | undefined {
    return this.props.description;
  }

  get canonicalUrl(): string | undefined {
    return this.props.canonicalUrl;
  }

  get isEmpty(): boolean {
    return (
      this.props.title === undefined &&
      this.props.description === undefined &&
      this.props.canonicalUrl === undefined
    );
  }
}

function emptyToUndefined(value: string | undefined): string | undefined {
  return value === undefined || value.length === 0 ? undefined : value;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
