import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@platform/ui";
import type { ProductVariantDto } from "@/lib/api/products";
import { formatCurrency } from "@/lib/format";
import type { Locale } from "@/lib/i18n";
import type { Dictionary } from "@/messages/en";

export function ProductVariantsCard({
  variants,
  t,
  locale,
}: {
  readonly variants: readonly ProductVariantDto[];
  readonly t: Dictionary;
  readonly locale: Locale;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.productDetail.variants}</CardTitle>
      </CardHeader>
      <CardContent className="p-0 sm:p-0">
        <Table aria-label={t.productDetail.variants}>
          <TableHeader>
            <TableRow>
              <TableHead>{t.productDetail.variantSku}</TableHead>
              <TableHead>{t.productDetail.variantOptions}</TableHead>
              <TableHead className="text-end">{t.productDetail.variantPrice}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {variants.map((variant) => (
              <TableRow key={variant.id}>
                <TableCell className="font-mono text-xs">{variant.sku}</TableCell>
                <TableCell className="text-muted-foreground text-sm">
                  {variant.selection === null
                    ? t.productDetail.noOptions
                    : Object.entries(variant.selection)
                        .map(([name, value]) => `${name}: ${value}`)
                        .join(", ")}
                </TableCell>
                <TableCell className="text-end font-medium tabular-nums">
                  {formatCurrency(locale, variant.priceAmountMinor, variant.currency)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
