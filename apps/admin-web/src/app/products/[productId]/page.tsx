import type { ReactNode } from "react";
import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { AlertTriangleIcon, ArrowLeftIcon, LockIcon, SearchXIcon } from "lucide-react";
import { Button, Card, CardContent } from "@platform/ui";
import { AppShell, type CurrentUser } from "@/components/app-shell";
import {
  ProductInventoryCard,
  ProductInventoryCardSkeleton,
} from "@/components/products/product-inventory-card";
import { ProductMediaSeoCard } from "@/components/products/product-media-seo-card";
import { ProductOrganizationCard } from "@/components/products/product-organization-card";
import { ProductStatusBadge } from "@/components/products/product-status-badge";
import { ProductVariantsCard } from "@/components/products/product-variants-card";
import { fetchProduct } from "@/lib/api/products";
import { formatDateTime } from "@/lib/format";
import { DEFAULT_LOCALE, dictionaryFor, isLocale, LOCALE_COOKIE } from "@/lib/i18n";

/** No authenticated session in admin-web yet — see `app/page.tsx`'s identical placeholder. */
const CURRENT_USER: CurrentUser = {
  name: "Abdullah Nabil",
  role: "Owner",
  initials: "AN",
};

interface ProductDetailPageProps {
  readonly params: Promise<{ readonly productId: string }>;
}

/**
 * The Product Detail screen (Phase A.30). Resolves the real `GET /products/:productId` endpoint.
 * Inventory gets its own `<Suspense>` boundary (separate bounded context) so a slow/failed
 * Inventory read never blocks the rest of the product from rendering — same streaming discipline
 * as the Order Detail screen.
 */
export default async function ProductDetailPage({ params }: ProductDetailPageProps) {
  const stored = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(stored) ? stored : DEFAULT_LOCALE;
  const t = dictionaryFor(locale);
  const { productId } = await params;

  const result = await fetchProduct(productId);

  if (result.outcome === "unauthorized") {
    return (
      <AppShell t={t} locale={locale} activeNavId="products" user={CURRENT_USER}>
        <StatePanel
          icon={<LockIcon aria-hidden="true" className="size-5" />}
          message={t.productDetail.unauthorized}
          backLabel={t.productDetail.back}
        />
      </AppShell>
    );
  }
  if (result.outcome === "not_found") {
    return (
      <AppShell t={t} locale={locale} activeNavId="products" user={CURRENT_USER}>
        <StatePanel
          icon={<SearchXIcon aria-hidden="true" className="size-5" />}
          message={t.productDetail.notFound}
          backLabel={t.productDetail.back}
        />
      </AppShell>
    );
  }
  if (result.outcome === "error") {
    return (
      <AppShell t={t} locale={locale} activeNavId="products" user={CURRENT_USER}>
        <StatePanel
          icon={<AlertTriangleIcon aria-hidden="true" className="size-5" />}
          message={t.productDetail.error}
          backLabel={t.productDetail.back}
        />
      </AppShell>
    );
  }

  const product = result.product;

  return (
    <AppShell t={t} locale={locale} activeNavId="products" user={CURRENT_USER}>
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6">
        <div>
          <Button variant="ghost" size="sm" asChild className="-ms-2 mb-2">
            <Link href="/products">
              <ArrowLeftIcon aria-hidden="true" className="rtl:-scale-x-100" />
              {t.productDetail.back}
            </Link>
          </Button>

          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-4xl font-semibold tracking-tight">{product.name}</h1>
            <ProductStatusBadge status={product.status} t={t} />
          </div>
          <p className="text-muted-foreground mt-1 text-sm">
            {t.productDetail.sku}: <span className="font-mono">{product.sku}</span> ·{" "}
            {t.productDetail.slug}: <span className="font-mono">{product.slug}</span>
          </p>
          {product.scheduledAt !== null && (
            <p className="text-muted-foreground mt-1 text-sm">
              {t.productDetail.scheduledFor.replace(
                "{date}",
                formatDateTime(locale, product.scheduledAt),
              )}
            </p>
          )}
        </div>

        <div className="grid gap-6 xl:grid-cols-3 [&>*]:min-w-0">
          <div className="flex flex-col gap-6 xl:col-span-2">
            <ProductVariantsCard variants={product.variants} t={t} locale={locale} />
            <Suspense fallback={<ProductInventoryCardSkeleton t={t} />}>
              <ProductInventoryCard productId={product.id} t={t} />
            </Suspense>
          </div>

          <div className="flex flex-col gap-6">
            <ProductOrganizationCard
              brandId={product.brandId}
              categoryIds={product.categoryIds}
              options={product.options}
              t={t}
            />
            <ProductMediaSeoCard
              mediaAssetIds={product.mediaAssetIds}
              seoTitle={product.seoTitle}
              seoDescription={product.seoDescription}
              t={t}
            />
          </div>
        </div>
      </div>
    </AppShell>
  );
}

function StatePanel({
  icon,
  message,
  backLabel,
}: {
  readonly icon: ReactNode;
  readonly message: string;
  readonly backLabel: string;
}) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 py-12">
      <Card>
        <CardContent className="text-muted-foreground flex flex-col items-center gap-4 px-4 py-12 text-center sm:px-5">
          {icon}
          <p role="note">{message}</p>
          <Button variant="outline" asChild>
            <Link href="/products">
              <ArrowLeftIcon aria-hidden="true" className="rtl:-scale-x-100" />
              {backLabel}
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
