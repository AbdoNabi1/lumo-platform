import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from "@platform/ui";
import { fetchFulfillmentByOrder } from "@/lib/api/fulfillment";
import { formatDateTime } from "@/lib/format";
import type { Locale } from "@/lib/i18n";
import type { Dictionary } from "@/messages/en";
import { FulfillmentStatusBadge } from "./order-status-badge";

/**
 * Resolves the order's fulfillment via `GET /orders/:orderId/fulfillment` (Phase A.30 —
 * Fulfillment previously had no read API keyed by order reference; `FulfillmentOrderRepository.
 * findByOrderRef` closed that gap). An async Server Component in its own `<Suspense>` boundary so
 * a slow/failed Fulfillment lookup never blocks the rest of the order from rendering.
 */
export async function OrderFulfillmentCard({
  orderId,
  t,
  locale,
}: {
  readonly orderId: string;
  readonly t: Dictionary;
  readonly locale: Locale;
}) {
  const result = await fetchFulfillmentByOrder(orderId);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.orderDetail.fulfillment}</CardTitle>
      </CardHeader>
      <CardContent>
        {result.outcome === "ok" ? (
          <dl className="flex flex-col gap-2 text-sm">
            <Row label={t.orderDetail.fulfillmentStatus}>
              <FulfillmentStatusBadge status={result.fulfillment.status} t={t} />
            </Row>
            <Row label={t.orderDetail.fulfillmentItems}>
              <span className="tabular-nums">{result.fulfillment.items.length}</span>
            </Row>
            {result.fulfillment.carrier !== null && (
              <Row label={t.orderDetail.fulfillmentCarrier}>
                <span>{result.fulfillment.carrier}</span>
              </Row>
            )}
            {result.fulfillment.trackingNumber !== null && (
              <Row label={t.orderDetail.fulfillmentTracking}>
                <span className="font-mono text-xs">{result.fulfillment.trackingNumber}</span>
              </Row>
            )}
            {result.fulfillment.deliveredAt !== null && (
              <p className="text-muted-foreground text-xs">
                {t.orderDetail.fulfillmentDelivered.replace(
                  "{date}",
                  formatDateTime(locale, result.fulfillment.deliveredAt),
                )}
              </p>
            )}
          </dl>
        ) : result.outcome === "not_found" ? (
          <p className="text-muted-foreground text-sm">{t.orderDetail.fulfillmentNotRequested}</p>
        ) : (
          <p className="text-muted-foreground text-sm">{t.orderDetail.fulfillmentUnavailable}</p>
        )}
      </CardContent>
    </Card>
  );
}

function Row({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function OrderFulfillmentCardSkeleton({ t }: { readonly t: Dictionary }) {
  return (
    <Card aria-busy="true">
      <CardHeader>
        <CardTitle>{t.orderDetail.fulfillment}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
      </CardContent>
    </Card>
  );
}
