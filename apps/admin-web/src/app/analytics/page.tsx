import { cookies } from "next/headers";
import { BarChart3Icon } from "lucide-react";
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
 * The Analytics screen (Phase A.30). No live data path exists to wire this to: Analytics
 * (`services/analytics`) only catalogs metric/dimension *definitions* — its own controller
 * doc comment explains why a query-execution endpoint isn't built there (no populated
 * `AnalyticsReadStore`, no CDC pipeline). Reporting's `AnalyticsQueryPort` is wired to
 * `InMemoryAnalyticsQuery` in this composition, which unconditionally returns `rows: []`. Rather
 * than fabricate revenue/order/conversion numbers, this screen states the real gap plainly — the
 * same "never fake it" discipline as the Dashboard's `data.demoBadge` disclosure, but honest about
 * "unavailable" instead of showing sample numbers.
 */
export default async function AnalyticsPage() {
  const stored = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(stored) ? stored : DEFAULT_LOCALE;
  const t = dictionaryFor(locale);

  return (
    <AppShell t={t} locale={locale} activeNavId="analytics" user={CURRENT_USER}>
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6">
        <header>
          <h1 className="text-4xl font-semibold tracking-tight">{t.analyticsPage.title}</h1>
          <p className="text-md text-muted-foreground mt-1">{t.analyticsPage.subtitle}</p>
        </header>

        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-16 text-center">
            <span
              className="bg-secondary text-secondary-foreground flex size-12 items-center justify-center rounded-lg"
              aria-hidden="true"
            >
              <BarChart3Icon className="size-6" />
            </span>
            <h2 className="text-2xl font-semibold tracking-tight">
              {t.analyticsPage.unavailableTitle}
            </h2>
            <p className="text-muted-foreground max-w-xl text-sm">
              {t.analyticsPage.unavailableBody}
            </p>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
