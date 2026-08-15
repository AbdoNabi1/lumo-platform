import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangleIcon, ArrowLeftIcon, PackageIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, Separator } from "@platform/ui";
import { AddToCartButton } from "@/components/add-to-cart-button";
import { AvailabilityBadge, PriceLabel } from "@/components/product-card";
import { SiteHeader } from "@/components/site-header";
import { StatePanel } from "@/components/state-panel";
import { AvailabilityBook, PriceBook, resolveProductBySlug } from "@/lib/catalog";
import { DEFAULT_LOCALE, dictionaryFor, isLocale, LOCALE_COOKIE } from "@/lib/i18n";

/**
 * Product Detail. Only fields the public `/public/products` DTO actually carries are shown —
 * `name`, `sku`, `slug`, `variants[].{id,sku}`, plus price (Pricing's product-level, real
 * `getPrices()`) and availability (Inventory, summed across warehouses). The DTO has no
 * description, image/media, brand, or category fields, so none are rendered — see the Phase 2
 * report for the full list of fields evaluated and why each was included or omitted.
 */
export default async function ProductDetailPage({
  params,
}: {
  readonly params: Promise<{ readonly slug: string }>;
}) {
  const { slug } = await params;
  const stored = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(stored) ? stored : DEFAULT_LOCALE;
  const t = dictionaryFor(locale);

  const result = await resolveProductBySlug(slug);

  if (result.status === "not-found") {
    notFound();
  }

  if (result.status === "error") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 p-8">
        <SiteHeader t={t} locale={locale} />
        <StatePanel
          icon={<AlertTriangleIcon className="size-6" />}
          title={t.product.errorTitle}
          body={t.product.errorBody}
          action={{ href: "/", label: t.product.backToShop }}
        />
      </main>
    );
  }

  const { product } = result;
  const [priceBook, availabilityBook] = await Promise.all([
    PriceBook.load(),
    AvailabilityBook.load(),
  ]);
  const price = priceBook?.resolve(product.id) ?? { status: "unavailable" as const };
  const availability = availabilityBook?.resolve(product.id) ?? { status: "unknown" as const };

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 p-8">
      <SiteHeader t={t} locale={locale} />

      <Link href="/" className="text-muted-foreground inline-flex items-center gap-1.5 text-sm">
        <ArrowLeftIcon aria-hidden="true" className="size-4 rtl:rotate-180" />
        {t.product.backToShop}
      </Link>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <span
              className="bg-secondary text-secondary-foreground flex size-9 shrink-0 items-center justify-center rounded-md"
              aria-hidden="true"
            >
              <PackageIcon className="size-4" />
            </span>
            <h1>
              <CardTitle as="div">{product.name}</CardTitle>
            </h1>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-muted-foreground text-sm">
            {t.product.sku}: {product.sku}
          </p>

          <div className="flex items-center gap-3">
            <PriceLabel price={price} t={t} locale={locale} />
            <AvailabilityBadge availability={availability} t={t} locale={locale} />
          </div>

          {price.status === "ok" && (
            <AddToCartButton
              productId={product.id}
              outOfStock={availability.status === "ok" && availability.available <= 0}
              t={t}
            />
          )}

          {product.variants.length > 0 && (
            <>
              <Separator />
              <div className="flex flex-col gap-2">
                <h2 className="text-sm font-semibold">{t.product.variants}</h2>
                <ul className="flex flex-col gap-2">
                  {product.variants.map((variant) => (
                    <li
                      key={variant.id}
                      className="border-border rounded-md border px-3 py-2 text-sm"
                    >
                      {t.product.variantSku.replace("{sku}", variant.sku)}
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
