import { Suspense } from "react";
import { cookies } from "next/headers";
import { InfoIcon } from "lucide-react";
import { AppShell, type CurrentUser } from "@/components/app-shell";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { KpiCard } from "@/components/dashboard/kpi-card";
import {
  RecentOrdersSection,
  RecentOrdersSkeleton,
} from "@/components/dashboard/recent-orders-section";
import { SalesByChannel } from "@/components/dashboard/sales-by-channel";
import { SalesOverview } from "@/components/dashboard/sales-overview";
import { TopProducts } from "@/components/dashboard/top-products";
import { getDashboardData } from "@/data/dashboard";
import { formatDateRange } from "@/lib/format";
import { DEFAULT_LOCALE, dictionaryFor, isLocale, LOCALE_COOKIE } from "@/lib/i18n";

/**
 * The Lumo Dashboard.
 *
 * A server component: it resolves the locale and the dashboard payload, then renders the
 * whole page from Lumo Design System primitives. No figure on this page is written into a
 * component — every number arrives through `DashboardData`, except Recent Orders, which
 * resolves the real `GET /orders` endpoint in its own Suspense boundary (`RecentOrdersSection`).
 */

// There is no authenticated session in this app yet, so the operator shown in the chrome is
// declared here rather than invented inside a component. Replace this with the real session
// read once Identity is wired in — nothing else on the page has to change.
const CURRENT_USER: CurrentUser = {
  name: "Abdullah Nabil",
  role: "Owner",
  initials: "AN",
};

export default async function DashboardPage() {
  const stored = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(stored) ? stored : DEFAULT_LOCALE;
  const t = dictionaryFor(locale);
  const data = await getDashboardData();

  const rangeLabel = formatDateRange(locale, data.period.startIso, data.period.endIso);
  const comparisonLabel = formatDateRange(
    locale,
    data.period.comparisonStartIso,
    data.period.comparisonEndIso,
  );

  return (
    <AppShell t={t} locale={locale} activeNavId="dashboard" user={CURRENT_USER}>
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 sm:gap-8">
        <DashboardHeader
          t={t}
          userName={CURRENT_USER.name.split(" ")[0] ?? CURRENT_USER.name}
          rangeLabel={rangeLabel}
          provenance={data.provenance}
        />

        {data.provenance === "demo" ? (
          <>
            <p
              role="note"
              className="border-warning-subtle bg-warning-subtle text-warning-foreground flex items-start gap-2.5 rounded-lg border px-4 py-3 text-base"
            >
              <InfoIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {t.data.demoExplanation}
            </p>

            <div className="grid gap-4 xl:grid-cols-3 [&>*]:min-w-0">
              <Suspense fallback={<RecentOrdersSkeleton t={t} />}>
                <RecentOrdersSection t={t} locale={locale} />
              </Suspense>
            </div>
          </>
        ) : (
          <>
            {/*
              `[&>*]:min-w-0` on every grid: a grid item defaults to `min-width: auto`, which
              lets a wide child (a chart's axis row, a table) push the whole page sideways
              instead of scrolling inside its own card.
            */}
            <section
              aria-label={t.header.title}
              className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 [&>*]:min-w-0"
            >
              {data.kpis.map((kpi) => (
                <KpiCard
                  key={kpi.id}
                  kpi={kpi}
                  t={t}
                  locale={locale}
                  comparisonLabel={comparisonLabel}
                />
              ))}
            </section>

            <div className="grid gap-4 xl:grid-cols-3 [&>*]:min-w-0">
              <SalesOverview
                points={data.sales}
                t={t}
                locale={locale}
                currency={data.currency}
                className="xl:col-span-2"
              />
              <Suspense fallback={<RecentOrdersSkeleton t={t} />}>
                <RecentOrdersSection t={t} locale={locale} />
              </Suspense>
            </div>

            <div className="grid gap-4 xl:grid-cols-3 [&>*]:min-w-0">
              <TopProducts
                products={data.topProducts}
                t={t}
                locale={locale}
                className="xl:col-span-2"
              />
              <SalesByChannel
                channels={data.channels}
                total={data.totalChannelRevenue}
                t={t}
                locale={locale}
              />
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
