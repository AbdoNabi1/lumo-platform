import { cookies } from "next/headers";
import { MegaphoneIcon } from "lucide-react";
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
 * The Marketing screen (Phase A.30). Audited: no `services/marketing` context, no campaign
 * aggregate anywhere in the codebase — only a bare `campaignRef` string on Coupon/Promotion with
 * no owning data. Building a campaigns list here would mean inventing status/channels/dates/
 * performance metrics wholesale, which the task's "never fabricate" rule forbids. This screen
 * states that gap honestly instead.
 */
export default async function MarketingPage() {
  const stored = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(stored) ? stored : DEFAULT_LOCALE;
  const t = dictionaryFor(locale);

  return (
    <AppShell t={t} locale={locale} activeNavId="marketing" user={CURRENT_USER}>
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6">
        <header>
          <h1 className="text-4xl font-semibold tracking-tight">{t.marketingPage.title}</h1>
          <p className="text-md text-muted-foreground mt-1">{t.marketingPage.subtitle}</p>
        </header>

        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-16 text-center">
            <span
              className="bg-secondary text-secondary-foreground flex size-12 items-center justify-center rounded-lg"
              aria-hidden="true"
            >
              <MegaphoneIcon className="size-6" />
            </span>
            <h2 className="text-2xl font-semibold tracking-tight">
              {t.marketingPage.unavailableTitle}
            </h2>
            <p className="text-muted-foreground max-w-xl text-sm">
              {t.marketingPage.unavailableBody}
            </p>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
