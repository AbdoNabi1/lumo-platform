import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

/** Robots indexing directive for a target (page/profile). */
export interface RobotsDirectiveProps {
  readonly index: boolean;
  readonly follow: boolean;
}

/** A robots directive — whether a target may be indexed and its links followed. */
export class RobotsDirective extends ValueObject<RobotsDirectiveProps> {
  static create(index: boolean, follow: boolean): RobotsDirective {
    return new RobotsDirective({ index, follow });
  }

  static from(props: RobotsDirectiveProps): RobotsDirective {
    return new RobotsDirective(props);
  }

  /** Renders the `robots` meta content, e.g. `index,follow` / `noindex,nofollow`. */
  get content(): string {
    return `${this.props.index ? "index" : "noindex"},${this.props.follow ? "follow" : "nofollow"}`;
  }

  get index(): boolean { return this.props.index; }
  get follow(): boolean { return this.props.follow; }
}

export type RedirectKind = "permanent" | "temporary";

/** Maps a redirect kind to its HTTP status code. */
export function redirectStatusCode(kind: RedirectKind): 301 | 302 {
  return kind === "permanent" ? 301 : 302;
}

interface SitemapEntryProps {
  readonly loc: string;
  readonly changefreq: string;
  readonly priority: number;
  readonly lastmod: string | null;
}

/** A single URL entry in a generated sitemap. */
export class SitemapEntry extends ValueObject<SitemapEntryProps> {
  static create(loc: string, opts: { changefreq?: string; priority?: number; lastmod?: string | null } = {}): Result<SitemapEntry, ValidationError> {
    if (loc.trim().length === 0) return err(new ValidationError("Invalid sitemap entry", [{ field: "loc", message: "required" }]));
    const priority = opts.priority ?? 0.5;
    if (priority < 0 || priority > 1) return err(new ValidationError("Invalid sitemap entry", [{ field: "priority", message: "must be between 0 and 1" }]));
    return ok(new SitemapEntry({ loc: loc.trim(), changefreq: opts.changefreq ?? "weekly", priority, lastmod: opts.lastmod ?? null }));
  }

  static from(props: SitemapEntryProps): SitemapEntry {
    return new SitemapEntry(props);
  }

  get loc(): string { return this.props.loc; }
  get changefreq(): string { return this.props.changefreq; }
  get priority(): number { return this.props.priority; }
  get lastmod(): string | null { return this.props.lastmod; }
}
