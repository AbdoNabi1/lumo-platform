import { cookies } from "next/headers";
import { BlocksIcon } from "lucide-react";
import { Card, CardContent } from "@platform/ui";
import { AppShell, type CurrentUser } from "@/components/app-shell";
import { DEFAULT_LOCALE, dictionaryFor, isLocale, LOCALE_COOKIE } from "@/lib/i18n";

/** No authenticated session in admin-web yet — see `app/page.tsx`'s identical placeholder. */
const CURRENT_USER: CurrentUser = {
  name: "Abdullah Nabil",
  role: "Owner",
  initials: "AN",
};

/**
 * The Integrations screen (Phase A.30). Audited: `docs/growth/03-INTEGRATIONS_HUB_SPEC.md` is a
 * contract-only spec ("Status: CONTRACT ... No application code") that explicitly states this is
 * a net-new operator surface requiring approval before any UI is built. No bounded context, no
 * repository, no admin route exists to read connection/config status from. Building a list here
 * would mean inventing every field — this screen states the real gap instead.
 */
export default async function IntegrationsPage() {
  const stored = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(stored) ? stored : DEFAULT_LOCALE;
  const t = dictionaryFor(locale);

  return (
    <AppShell t={t} locale={locale} activeNavId="integrations" user={CURRENT_USER}>
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6">
        <header>
          <h1 className="text-4xl font-semibold tracking-tight">{t.integrationsPage.title}</h1>
          <p className="text-md text-muted-foreground mt-1">{t.integrationsPage.subtitle}</p>
        </header>

        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-16 text-center">
            <span
              className="bg-secondary text-secondary-foreground flex size-12 items-center justify-center rounded-lg"
              aria-hidden="true"
            >
              <BlocksIcon className="size-6" />
            </span>
            <h2 className="text-2xl font-semibold tracking-tight">
              {t.integrationsPage.unavailableTitle}
            </h2>
            <p className="text-muted-foreground max-w-xl text-sm">
              {t.integrationsPage.unavailableBody}
            </p>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
