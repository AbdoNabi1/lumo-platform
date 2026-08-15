import { cookies } from "next/headers";
import { InfoIcon } from "lucide-react";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@platform/ui";
import { AppShell, type CurrentUser } from "@/components/app-shell";
import { LocaleSwitch } from "@/components/locale-switch";
import { DEFAULT_LOCALE, dictionaryFor, isLocale, LOCALE_COOKIE } from "@/lib/i18n";

/** No authenticated session in admin-web yet — see `app/page.tsx`'s identical placeholder. */
const CURRENT_USER: CurrentUser = {
  name: "Abdullah Nabil",
  role: "Owner",
  initials: "AN",
};

/**
 * The Settings screen (Phase A.30). Split by real ownership rather than presented as one flat
 * form: "Interface" is genuinely admin-web-only (the language toggle, reusing the same
 * `setLocale` server action the topbar switcher already calls). "Workspace & billing" names real,
 * backend-owned aggregates (Tenancy's `Workspace.config`, Licensing's `Plan`/`Subscription`) that
 * this build cannot read back — not because a read method is missing, but because admin-web has no
 * authenticated session to resolve *which* workspace/tenant is "current" (see Phase A.30's Admin
 * Authentication audit), and neither context exposes a list to discover one without that. Shown as
 * an explicit unavailable state rather than a guessed or hardcoded tenant id.
 */
export default async function SettingsPage() {
  const stored = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(stored) ? stored : DEFAULT_LOCALE;
  const t = dictionaryFor(locale);

  return (
    <AppShell t={t} locale={locale} activeNavId="settings" user={CURRENT_USER}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <header>
          <h1 className="text-4xl font-semibold tracking-tight">{t.settingsPage.title}</h1>
          <p className="text-md text-muted-foreground mt-1">{t.settingsPage.subtitle}</p>
        </header>

        <Card>
          <CardHeader>
            <CardTitle>{t.settingsPage.frontendSection}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="text-muted-foreground text-sm">{t.settingsPage.frontendBody}</p>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium">{t.settingsPage.languageLabel}</span>
              <LocaleSwitch locale={locale} label={t.settingsPage.languageLabel} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t.settingsPage.backendSection}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="text-muted-foreground text-sm">{t.settingsPage.backendBody}</p>
            <div className="flex items-center gap-2">
              <Badge variant="outline">
                <InfoIcon aria-hidden="true" className="size-3.5" />
                {t.settingsPage.unavailableLabel}
              </Badge>
            </div>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
