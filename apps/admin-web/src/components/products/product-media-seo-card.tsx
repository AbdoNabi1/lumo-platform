import { Card, CardContent, CardHeader, CardTitle } from "@platform/ui";
import type { Dictionary } from "@/messages/en";

export function ProductMediaSeoCard({
  mediaAssetIds,
  seoTitle,
  seoDescription,
  t,
}: {
  readonly mediaAssetIds: readonly string[];
  readonly seoTitle: string | null;
  readonly seoDescription: string | null;
  readonly t: Dictionary;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.productDetail.media}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div>
          {mediaAssetIds.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t.productDetail.noMedia}</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {mediaAssetIds.map((assetId) => (
                <li key={assetId} className="text-muted-foreground">
                  {t.productDetail.mediaReference}:{" "}
                  <span className="font-mono text-xs">{assetId}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <p className="text-muted-foreground mb-1 text-xs font-medium">{t.productDetail.seo}</p>
          {seoTitle === null && seoDescription === null ? (
            <p className="text-muted-foreground text-sm">{t.productDetail.noSeo}</p>
          ) : (
            <div className="text-sm">
              {seoTitle !== null && <p className="font-medium">{seoTitle}</p>}
              {seoDescription !== null && (
                <p className="text-muted-foreground mt-1">{seoDescription}</p>
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
