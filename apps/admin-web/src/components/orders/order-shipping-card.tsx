import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from "@platform/ui";
import { fetchFulfillmentByOrder } from "@/lib/api/fulfillment";
import { fetchShipmentByFulfillment } from "@/lib/api/shipping";
import { formatDateTime } from "@/lib/format";
import type { Locale } from "@/lib/i18n";
import type { Dictionary } from "@/messages/en";
import { ShipmentStatusBadge } from "./order-status-badge";

/**
 * Shipping is keyed off the fulfillment order, not the order itself (`Shipment.fulfillmentRef`
 * has no direct order reference — `services/shipping`'s own domain model, confirmed by
 * `PrismaShipmentRepository`). So this resolves in two hops: `GET /orders/:orderId/fulfillment`
 * to find the fulfillment order, then `GET /fulfillments/:fulfillmentOrderId/shipment` — both
 * newly added read paths (Phase A.30), neither context had one before. An async Server Component
 * in its own `<Suspense>` boundary so a slow/failed lookup never blocks the rest of the order.
 * Never fabricates a tracking URL — Shipping's `Carrier` is provider-agnostic by design and owns
 * no URL template.
 */
export async function OrderShippingCard({
  orderId,
  t,
  locale,
}: {
  readonly orderId: string;
  readonly t: Dictionary;
  readonly locale: Locale;
}) {
  const fulfillmentResult = await fetchFulfillmentByOrder(orderId);

  if (fulfillmentResult.outcome !== "ok") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t.orderDetail.shippingPanel}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground text-sm">
            {fulfillmentResult.outcome === "not_found"
              ? t.orderDetail.shippingNotYetFulfilled
              : t.orderDetail.shippingUnavailable}
          </p>
        </CardContent>
      </Card>
    );
  }

  const result = await fetchShipmentByFulfillment(fulfillmentResult.fulfillment.id);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.orderDetail.shippingPanel}</CardTitle>
      </CardHeader>
      <CardContent>
        {result.outcome === "ok" ? (
          <dl className="flex flex-col gap-2 text-sm">
            <Row label={t.orderDetail.shippingStatus}>
              <ShipmentStatusBadge status={result.shipment.status} t={t} />
            </Row>
            {result.shipment.carrier !== null && (
              <Row label={t.orderDetail.shippingCarrier}>
                <span>{result.shipment.carrier}</span>
              </Row>
            )}
            {result.shipment.carrierService !== null && (
              <Row label={t.orderDetail.shippingService}>
                <span>{result.shipment.carrierService}</span>
              </Row>
            )}
            <Row label={t.orderDetail.shippingTracking}>
              {result.shipment.trackingNumber !== null ? (
                <span className="font-mono text-xs">{result.shipment.trackingNumber}</span>
              ) : (
                <span className="text-muted-foreground">
                  {t.orderDetail.shippingTrackingUrlUnavailable}
                </span>
              )}
            </Row>
            {result.shipment.shippedAt !== null && (
              <p className="text-muted-foreground text-xs">
                {t.orderDetail.shippingShipped.replace(
                  "{date}",
                  formatDateTime(locale, result.shipment.shippedAt),
                )}
              </p>
            )}
            {result.shipment.deliveredAt !== null && (
              <p className="text-muted-foreground text-xs">
                {t.orderDetail.shippingDelivered.replace(
                  "{date}",
                  formatDateTime(locale, result.shipment.deliveredAt),
                )}
              </p>
            )}
          </dl>
        ) : result.outcome === "not_found" ? (
          <p className="text-muted-foreground text-sm">{t.orderDetail.shippingNotRequested}</p>
        ) : (
          <p className="text-muted-foreground text-sm">{t.orderDetail.shippingUnavailable}</p>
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

export function OrderShippingCardSkeleton({ t }: { readonly t: Dictionary }) {
  return (
    <Card aria-busy="true">
      <CardHeader>
        <CardTitle>{t.orderDetail.shippingPanel}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
      </CardContent>
    </Card>
  );
}
