import type { ReactNode } from "react";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { AlertTriangleIcon, InfoIcon, LockIcon, PercentIcon } from "lucide-react";
import {
  Badge,
  Card,
  CardContent,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@platform/ui";
import { AppShell, type CurrentUser } from "@/components/app-shell";
import { DiscountsPagination } from "@/components/discounts/discounts-pagination";
import { fetchCouponsPage } from "@/lib/api/discounts";
import { formatDateTime } from "@/lib/format";
import { DEFAULT_LOCALE, dictionaryFor, isLocale, LOCALE_COOKIE, type Locale } from "@/lib/i18n";
import type { Dictionary } from "@/messages/en";

/** No authenticated session in admin-web yet — see `app/page.tsx`'s identical placeholder. */
const CURRENT_USER: CurrentUser = {
  name: "Abdullah Nabil",
  role: "Owner",
  initials: "AN",
};

const PAGE_SIZE = 20;

const STATUS_VARIANT: Readonly<Record<string, "success" | "outline" | "warning" | "neutral">> = {
  active: "success",
  disabled: "outline",
  expired: "outline",
  depleted: "warning",
};

interface DiscountsPageProps {
  readonly searchParams: Promise<{ readonly after?: string }>;
}

/**
 * The Discounts screen (Phase A.30), backed by `GET /coupons` (Coupons context — the discount
 * *code* itself). "Type"/"value" live on the `Promotion` a coupon authorizes
 * (`services/promotions`), not on the coupon, and Promotions has no list capability of its own
 * yet — shown honestly via `t.discountsPage.note` rather than joined/invented.
 */
export default async function DiscountsPage({ searchParams }: DiscountsPageProps) {
  const stored = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(stored) ? stored : DEFAULT_LOCALE;
  const t = dictionaryFor(locale);
  const params = await searchParams;

  return (
    <AppShell t={t} locale={locale} activeNavId="discounts" user={CURRENT_USER}>
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6">
        <header>
          <h1 className="text-4xl font-semibold tracking-tight">{t.discountsPage.title}</h1>
          <p className="text-md text-muted-foreground mt-1">{t.discountsPage.subtitle}</p>
        </header>

        <p className="text-muted-foreground flex items-start gap-2 text-xs">
          <InfoIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {t.discountsPage.note}
        </p>

        <Suspense key={params.after ?? ""} fallback={<DiscountsTableSkeleton />}>
          <DiscountsResults first={PAGE_SIZE} after={params.after} t={t} locale={locale} />
        </Suspense>
      </div>
    </AppShell>
  );
}

async function DiscountsResults({
  first,
  after,
  t,
  locale,
}: {
  readonly first: number;
  readonly after: string | undefined;
  readonly t: Dictionary;
  readonly locale: Locale;
}) {
  const result = await fetchCouponsPage({ first, after });

  if (result.outcome === "unauthorized") {
    return (
      <StatePanel
        icon={<LockIcon aria-hidden="true" className="size-5" />}
        message={t.discountsPage.unauthorized}
      />
    );
  }
  if (result.outcome === "error") {
    return (
      <StatePanel
        icon={<AlertTriangleIcon aria-hidden="true" className="size-5" />}
        message={t.discountsPage.error}
      />
    );
  }
  if (result.items.length === 0) {
    return (
      <StatePanel
        icon={<PercentIcon aria-hidden="true" className="size-5" />}
        message={t.discountsPage.empty}
      />
    );
  }

  return (
    <Card>
      <CardContent className="p-0 sm:p-0">
        <Table aria-label={t.discountsPage.title}>
          <TableHeader>
            <TableRow>
              <TableHead>{t.discountsPage.columns.code}</TableHead>
              <TableHead>{t.discountsPage.columns.status}</TableHead>
              <TableHead>{t.discountsPage.columns.usage}</TableHead>
              <TableHead>{t.discountsPage.columns.expires}</TableHead>
              <TableHead>{t.discountsPage.columns.promotion}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.items.map((coupon) => (
              <TableRow key={coupon.id}>
                <TableCell className="font-mono font-medium">{coupon.code}</TableCell>
                <TableCell>
                  <Badge variant={STATUS_VARIANT[coupon.status] ?? "neutral"}>
                    {(t.discountStatus as Record<string, string>)[coupon.status] ?? coupon.status}
                  </Badge>
                </TableCell>
                <TableCell className="tabular-nums">
                  {coupon.usageCount}
                  {coupon.usageLimit !== null
                    ? ` / ${coupon.usageLimit}`
                    : ` (${t.discountsPage.unlimited})`}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {coupon.expiresAt !== null
                    ? formatDateTime(locale, coupon.expiresAt)
                    : t.discountsPage.noExpiry}
                </TableCell>
                <TableCell className="text-muted-foreground font-mono text-xs">
                  {coupon.promotionRef}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
      <div className="border-border flex items-center justify-between border-t px-4 py-3 sm:px-5">
        <DiscountsPagination
          hasNextPage={result.pageInfo.hasNextPage}
          endCursor={result.pageInfo.endCursor}
          t={t}
        />
      </div>
    </Card>
  );
}

function StatePanel({ icon, message }: { readonly icon: ReactNode; readonly message: string }) {
  return (
    <Card>
      <CardContent className="text-muted-foreground flex flex-col items-center gap-2 px-4 py-16 text-center text-base sm:px-5">
        {icon}
        <p role="note">{message}</p>
      </CardContent>
    </Card>
  );
}

function DiscountsTableSkeleton() {
  return (
    <Card aria-busy="true">
      <CardContent className="p-0 sm:p-0">
        <div className="flex flex-col">
          {Array.from({ length: 6 }, (_, index) => (
            <div
              key={index}
              className="border-border flex items-center gap-4 border-t px-4 py-3 first:border-t-0 sm:px-5"
            >
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-5 w-16 rounded-full" />
              <Skeleton className="h-4 w-16" />
              <Skeleton className="ms-auto h-4 w-32" />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
