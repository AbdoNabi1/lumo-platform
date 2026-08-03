import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ThemeToggle,
} from "@platform/ui";
import {
  getCategories,
  getCollections,
  getInventory,
  getProducts,
} from "@/lib/runtime-api";

/**
 * Foundation smoke-screen (Sprint 0.1) — NOT a business page.
 * Verifies the design tokens, dark mode, and the shared UI package are wired.
 * Phase 8.1: also renders Categories/Collections/Inventory once those read routes exist, each
 * degrading independently to a friendly fallback (no single failed fetch blocks the others).
 */
export default async function Home() {
  const [products, categories, collections, inventory] = await Promise.all([
    getProducts(),
    getCategories(),
    getCollections(),
    getInventory(),
  ]);
  const stockByProduct = new Map((inventory ?? []).map((item) => [item.productId, item.available]));

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 p-8">
      <header className="flex items-center justify-between">
        <span className="text-sm font-medium">Platform</span>
        <ThemeToggle />
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Foundation ready</CardTitle>
          <CardDescription>
            Monorepo bootstrap — Phase 2, Sprint 0.1. No business features yet.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">
            Design tokens, dark mode, and the shared UI package are wired. Toggle the theme to
            verify the frozen light/dark palette.
          </p>
          <div className="flex gap-2">
            <Button>Primary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="secondary">Secondary</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Products</CardTitle>
          <CardDescription>Live from the Catalog context via the Runtime API.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {products === null || products.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Connect the Runtime API to see live products — see docs/development/SETUP.md.
            </p>
          ) : (
            products.map((product) => {
              const variant = product.variants[0];
              const available = stockByProduct.get(product.id);
              return (
                <div
                  key={product.id}
                  className="flex items-center justify-between border-b pb-2 last:border-b-0"
                >
                  <span className="text-sm font-medium">{product.name}</span>
                  <span className="flex items-center gap-3 text-sm text-muted-foreground">
                    {available !== undefined && <span>{available} in stock</span>}
                    {variant !== undefined && (
                      <span>
                        {(variant.priceAmountMinor / 100).toFixed(2)} {variant.currency}
                      </span>
                    )}
                  </span>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Categories</CardTitle>
          <CardDescription>Live from the Catalog context via the Runtime API.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {categories === null || categories.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Connect the Runtime API to see live categories — see docs/development/SETUP.md.
            </p>
          ) : (
            categories.map((category) => (
              <div key={category.id} className="border-b pb-2 text-sm last:border-b-0">
                {category.name}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Collections</CardTitle>
          <CardDescription>Live from the Catalog context via the Runtime API.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {collections === null || collections.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Connect the Runtime API to see live collections — see docs/development/SETUP.md.
            </p>
          ) : (
            collections.map((collection) => (
              <div
                key={collection.id}
                className="flex items-center justify-between border-b pb-2 last:border-b-0"
              >
                <span className="text-sm font-medium">{collection.name}</span>
                <span className="text-sm text-muted-foreground">
                  {collection.productIds.length} products
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </main>
  );
}
