import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from "@platform/ui";
import { fetchReturnByOrder } from "@/lib/api/returns";
import { formatCurrency } from "@/lib/format";
import type { Locale } from "@/lib/i18n";
import type { Dictionary } from "@/messages/en";
import { ReturnStatusBadge } from "./order-status-badge";

/**
 * Resolves the order's return request via `GET /orders/:orderId/return` (Phase A.30 — Returns
 * previously had no read API keyed by order reference; `ReturnRequestRepository.findByOrderRef`
 * closed that gap). An async Server Component in its own `<Suspense>` boundary so a slow/failed
 * Returns lookup never blocks the rest of the order from rendering.
 */
export async function OrderReturnsCard({
  orderId,
  t,
  locale,
}: {
  readonly orderId: string;
  readonly t: Dictionary;
  readonly locale: Locale;
}) {
  const result = await fetchReturnByOrder(orderId);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.orderDetail.returns}</CardTitle>
      </CardHeader>
      <CardContent>
        {result.outcome === "ok" ? (
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">{t.orderDetail.returnStatus}</dt>
              <dd>
                <ReturnStatusBadge status={result.returnRequest.status} t={t} />
              </dd>
            </div>
            {result.returnRequest.rmaNumber !== null && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">{t.orderDetail.returnRma}</dt>
                <dd className="font-mono text-xs">{result.returnRequest.rmaNumber}</dd>
              </div>
            )}
            {result.returnRequest.approved !== null && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">{t.orderDetail.returnApproval}</dt>
                <dd>
                  <Badge variant={result.returnRequest.approved ? "success" : "destructive"}>
                    {result.returnRequest.approved
                      ? t.orderDetail.returnApproved
                      : t.orderDetail.returnRejected}
                  </Badge>
                </dd>
              </div>
            )}
            {result.returnRequest.refundOutcome !== null && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">{t.orderDetail.returnRefund}</dt>
                <dd>
                  {result.returnRequest.refundAmountMinor !== null &&
                  result.returnRequest.refundCurrency !== null
                    ? formatCurrency(
                        locale,
                        result.returnRequest.refundAmountMinor,
                        result.returnRequest.refundCurrency,
                      )
                    : result.returnRequest.refundOutcome}
                </dd>
              </div>
            )}

            <div>
              <p className="text-muted-foreground mb-1 text-xs font-medium">
                {t.orderDetail.returnItems}
              </p>
              <ul className="flex flex-col gap-1">
                {result.returnRequest.items.map((item) => (
                  <li key={item.orderItemRef} className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground truncate">
                      {item.productRef} × {item.quantity}
                    </span>
                    <span className="text-muted-foreground text-xs">{item.reasonCode}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : result.outcome === "not_found" ? (
          <p className="text-muted-foreground text-sm">{t.orderDetail.returnsNotRequested}</p>
        ) : (
          <p className="text-muted-foreground text-sm">{t.orderDetail.returnsUnavailable}</p>
        )}
      </CardContent>
    </Card>
  );
}

export function OrderReturnsCardSkeleton({ t }: { readonly t: Dictionary }) {
  return (
    <Card aria-busy="true">
      <CardHeader>
        <CardTitle>{t.orderDetail.returns}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
      </CardContent>
    </Card>
  );
}
