import { ValueObject } from "@platform/domain";

/**
 * A workspace's white-label / storefront configuration (ADR-0008 addendum §2). References the theme by ref (Theme
 * owns definitions) and carries branding, custom domain, locale/currency/timezone, markets and regional settings.
 * The foundation for white-label deployments. All fields optional (a fresh workspace has an empty config).
 */
export interface WorkspaceConfigProps {
  readonly themeRef: string | null;
  readonly logoRef: string | null;
  readonly domain: string | null;
  readonly locale: string | null;
  readonly defaultLanguage: string | null;
  readonly currency: string | null;
  readonly timezone: string | null;
  readonly markets: readonly string[];
  readonly branding: Readonly<Record<string, string>>;
  readonly regionalSettings: Readonly<Record<string, string>>;
}

export class WorkspaceConfig extends ValueObject<WorkspaceConfigProps> {
  static empty(): WorkspaceConfig {
    return new WorkspaceConfig({ themeRef: null, logoRef: null, domain: null, locale: null, defaultLanguage: null, currency: null, timezone: null, markets: [], branding: {}, regionalSettings: {} });
  }

  static create(props: Partial<WorkspaceConfigProps>): WorkspaceConfig {
    const base = WorkspaceConfig.empty().props;
    return new WorkspaceConfig({
      themeRef: props.themeRef ?? base.themeRef,
      logoRef: props.logoRef ?? base.logoRef,
      domain: props.domain ?? base.domain,
      locale: props.locale ?? base.locale,
      defaultLanguage: props.defaultLanguage ?? base.defaultLanguage,
      currency: props.currency ?? base.currency,
      timezone: props.timezone ?? base.timezone,
      markets: [...(props.markets ?? base.markets)],
      branding: { ...(props.branding ?? base.branding) },
      regionalSettings: { ...(props.regionalSettings ?? base.regionalSettings) },
    });
  }

  static from(props: WorkspaceConfigProps): WorkspaceConfig {
    return WorkspaceConfig.create(props);
  }

  /** Returns a new config with the given fields overlaid (a partial patch — unspecified fields are kept). */
  patch(patch: Partial<WorkspaceConfigProps>): WorkspaceConfig {
    return WorkspaceConfig.create({ ...this.props, ...patch });
  }

  get themeRef(): string | null { return this.props.themeRef; }
  get logoRef(): string | null { return this.props.logoRef; }
  get domain(): string | null { return this.props.domain; }
  get locale(): string | null { return this.props.locale; }
  get defaultLanguage(): string | null { return this.props.defaultLanguage; }
  get currency(): string | null { return this.props.currency; }
  get timezone(): string | null { return this.props.timezone; }
  get markets(): readonly string[] { return this.props.markets; }
  get branding(): Readonly<Record<string, string>> { return this.props.branding; }
  get regionalSettings(): Readonly<Record<string, string>> { return this.props.regionalSettings; }

  /** JSON-safe projection (Prisma JSONB): nulls become absent-friendly empty strings via the caller if needed. */
  toJSON(): WorkspaceConfigProps {
    return { themeRef: this.props.themeRef, logoRef: this.props.logoRef, domain: this.props.domain, locale: this.props.locale, defaultLanguage: this.props.defaultLanguage, currency: this.props.currency, timezone: this.props.timezone, markets: [...this.props.markets], branding: { ...this.props.branding }, regionalSettings: { ...this.props.regionalSettings } };
  }
}
