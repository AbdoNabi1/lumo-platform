import { Badge, Card, CardContent, CardHeader, CardTitle } from "@platform/ui";
import type { ProductOptionDto } from "@/lib/api/products";
import type { Dictionary } from "@/messages/en";

/**
 * Brand/category assignment is stored on Product as a bare id reference into a different
 * aggregate (`BrandRef`/`CategoryRef` — no name denormalized, no cross-context join here), so this
 * shows the honest reference rather than inventing a resolved name — same discipline as
 * `OrderCustomerCard` showing a raw `customerRef` when resolution isn't wired.
 */
export function ProductOrganizationCard({
  brandId,
  categoryIds,
  options,
  t,
}: {
  readonly brandId: string | null;
  readonly categoryIds: readonly string[];
  readonly options: readonly ProductOptionDto[];
  readonly t: Dictionary;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.productDetail.categories}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div>
          <p className="text-muted-foreground mb-1 text-xs font-medium">{t.productDetail.brand}</p>
          {brandId === null ? (
            <p className="text-muted-foreground text-sm">{t.productDetail.noBrand}</p>
          ) : (
            <p className="font-mono text-xs">{brandId}</p>
          )}
        </div>

        <div>
          <p className="text-muted-foreground mb-1 text-xs font-medium">
            {t.productDetail.categories}
          </p>
          {categoryIds.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t.productDetail.noCategories}</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {categoryIds.map((categoryId) => (
                <Badge key={categoryId} variant="outline" className="font-mono">
                  {categoryId}
                </Badge>
              ))}
            </div>
          )}
        </div>

        <div>
          <p className="text-muted-foreground mb-1 text-xs font-medium">
            {t.productDetail.options}
          </p>
          {options.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t.productDetail.noOptionsDeclared}</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {options.map((option) => (
                <li key={option.name}>
                  <span className="font-medium">{option.name}:</span>{" "}
                  <span className="text-muted-foreground">{option.values.join(", ")}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
