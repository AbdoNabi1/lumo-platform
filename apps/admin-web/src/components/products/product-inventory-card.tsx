import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@platform/ui";
import { fetchProductInventory } from "@/lib/api/products";
import type { Dictionary } from "@/messages/en";

/**
 * A product's stock across every warehouse (Phase A.30: Inventory had no "stock by product" query
 * at all — `GET /products/:productId/inventory` closes that gap). An async Server Component in its
 * own `<Suspense>` boundary so a slow/failed Inventory read never blocks the rest of the product
 * from rendering — same streaming discipline as the Order Detail screen's payment/customer cards.
 */
export async function ProductInventoryCard({
  productId,
  t,
}: {
  readonly productId: string;
  readonly t: Dictionary;
}) {
  const result = await fetchProductInventory(productId);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.productDetail.inventory}</CardTitle>
      </CardHeader>
      <CardContent
        className={result.outcome === "ok" && result.rows.length > 0 ? "p-0 sm:p-0" : undefined}
      >
        {result.outcome === "ok" && result.rows.length > 0 ? (
          <Table aria-label={t.productDetail.inventory}>
            <TableHeader>
              <TableRow>
                <TableHead>{t.productDetail.inventoryColumns.warehouse}</TableHead>
                <TableHead className="text-end">
                  {t.productDetail.inventoryColumns.onHand}
                </TableHead>
                <TableHead className="text-end">
                  {t.productDetail.inventoryColumns.reserved}
                </TableHead>
                <TableHead className="text-end">
                  {t.productDetail.inventoryColumns.available}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.rows.map((row) => (
                <TableRow key={row.warehouseId}>
                  <TableCell className="font-mono text-xs">{row.warehouseId}</TableCell>
                  <TableCell className="text-end tabular-nums">{row.onHand}</TableCell>
                  <TableCell className="text-end tabular-nums">{row.reserved}</TableCell>
                  <TableCell className="text-end font-medium tabular-nums">
                    {row.available}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : result.outcome === "ok" ? (
          <p className="text-muted-foreground text-sm">{t.productDetail.noInventory}</p>
        ) : (
          <p className="text-muted-foreground text-sm">{t.productDetail.inventoryUnavailable}</p>
        )}
      </CardContent>
    </Card>
  );
}

export function ProductInventoryCardSkeleton({ t }: { readonly t: Dictionary }) {
  return (
    <Card aria-busy="true">
      <CardHeader>
        <CardTitle>{t.productDetail.inventory}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {Array.from({ length: 2 }, (_, index) => (
          <Skeleton key={index} className="h-5 w-full" />
        ))}
      </CardContent>
    </Card>
  );
}
