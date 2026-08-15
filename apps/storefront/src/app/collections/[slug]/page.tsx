import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangleIcon, ArrowLeftIcon, PackageSearchIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@platform/ui";
import { ProductCard } from "@/components/product-card";
import { SiteHeader } from "@/components/site-header";
import { StatePanel } from "@/components/state-panel";
import { AvailabilityBook, PriceBook, resolveCollectionBySlug } from "@/lib/catalog";
import { DEFAULT_LOCALE, dictionaryFor, isLocale, LOCALE_COOKIE } from "@/lib/i18n";

/**
 * Collection Page. Membership comes from the collection's own `productIds` (curated order is
 * part of the public contract — `toCollectionDto` preserves array order, so member products
 * render in that order, not re-sorted). No filtering/search is added — the spec is explicit
 * that this phase doesn't add speculative discovery features.
 */
export default async function CollectionPage({
  params,
}: {
  readonly params: Promise<{ readonly slug: string }>;
}) {
  const { slug } = await params;
  const stored = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(stored) ? stored : DEFAULT_LOCALE;
  const t = dictionaryFor(locale);

  const result = await resolveCollectionBySlug(slug);

  if (result.status === "not-found") {
    notFound();
  }

  if (result.status === "error") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 p-8">
        <SiteHeader t={t} locale={locale} />
        <StatePanel
          icon={<AlertTriangleIcon className="size-6" />}
          title={t.collection.errorTitle}
          body={t.collection.errorBody}
          action={{ href: "/", label: t.collection.backToShop }}
        />
      </main>
    );
  }

  const { collection, products } = result;
  const [priceBook, availabilityBook] = await Promise.all([
    PriceBook.load(),
    AvailabilityBook.load(),
  ]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 p-8">
      <SiteHeader t={t} locale={locale} />

      <Link href="/" className="text-muted-foreground inline-flex items-center gap-1.5 text-sm">
        <ArrowLeftIcon aria-hidden="true" className="size-4 rtl:rotate-180" />
        {t.collection.backToShop}
      </Link>

      <Card>
        <CardHeader>
          <h1>
            <CardTitle as="div">{collection.name}</CardTitle>
          </h1>
        </CardHeader>
        <CardContent>
          <span className="text-muted-foreground text-sm">
            {t.collection.productCount.replace("{count}", String(products.length))}
          </span>
        </CardContent>
      </Card>

      {products.length === 0 ? (
        <Card>
          <CardContent className="text-muted-foreground flex flex-col items-center gap-2 py-10 text-center text-sm">
            <PackageSearchIcon aria-hidden="true" className="size-5" />
            <p role="note">{t.collection.empty}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {products.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              price={priceBook?.resolve(product.id) ?? { status: "unavailable" }}
              availability={availabilityBook?.resolve(product.id) ?? { status: "unknown" }}
              t={t}
              locale={locale}
            />
          ))}
        </div>
      )}
    </main>
  );
}
