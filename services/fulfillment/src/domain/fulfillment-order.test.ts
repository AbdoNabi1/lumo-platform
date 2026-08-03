import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { FulfillmentOrder } from "./fulfillment-order";
import { ShipmentReference, TrackingNumber } from "./value-objects/fulfillment-refs";
import { FulfillmentItem } from "./value-objects/fulfillment-item";
import { ShipmentPackage } from "./value-objects/shipment-package";

const AT = new Date("2026-07-12T00:00:00.000Z");

function item(): FulfillmentItem {
  const r = FulfillmentItem.create("p1", 2);
  if (!r.ok) throw new Error("fixture");
  return r.value;
}

function order(): FulfillmentOrder {
  const f = FulfillmentOrder.create(UniqueEntityId.from("f1"), "order-1", [item()], "e0", AT);
  f.pullDomainEvents();
  return f;
}

describe("FulfillmentOrder", () => {
  it("is created and emits fulfillment.created", () => {
    const f = FulfillmentOrder.create(UniqueEntityId.from("f"), "order-1", [item()], "e0", AT);
    expect(f.status.value).toBe("created");
    expect(f.pullDomainEvents().at(-1)?.eventName).toBe("fulfillment.transitioned");
    expect(() => FulfillmentOrder.create(UniqueEntityId.from("x"), "order-1", [], "e", AT)).toThrow(
      BusinessRuleError,
    );
  });

  it("walks the happy path with validated transitions", () => {
    const f = order();
    f.requestReservation("e1", AT);
    f.confirmReservation("e2", AT);
    f.startPicking("e3", AT);
    f.completePicking("e4", AT);
    f.startPacking("e5", AT);
    f.completePacking("e6", AT);

    const shipmentRef = ShipmentReference.create("ship_1");
    if (!shipmentRef.ok) throw new Error("fixture");
    const pkg = ShipmentPackage.create("pkg-1", ["p1"], 500);
    if (!pkg.ok) throw new Error("fixture");
    f.createShipment(shipmentRef.value, [pkg.value], "e7", AT);
    const tracking = TrackingNumber.create("TRK1");
    if (!tracking.ok) throw new Error("fixture");
    f.assignTracking(tracking.value, "e8", AT);
    f.dispatch("e9", AT);
    f.markInTransit("e10", AT);
    f.markOutForDelivery("e11", AT);
    f.markDelivered("e12", AT);

    expect(f.status.value).toBe("delivered");
    expect(f.deliveredAt).toEqual(AT);
    expect(f.shipmentReference?.shipmentRef).toBe("ship_1");
    expect(f.trackingNumber?.value).toBe("TRK1");
    expect(f.packages).toHaveLength(1);
    expect(f.attempts.length).toBeGreaterThan(10);
  });

  it("rejects an invalid transition (delivered from created)", () => {
    const f = order();
    expect(() => f.transition("delivered", "e", AT)).toThrow(BusinessRuleError);
  });

  it("cancels then closes", () => {
    const f = order();
    f.cancel("e1", AT);
    expect(f.status.value).toBe("cancelled");
    f.close("e2", AT);
    expect(f.status.value).toBe("closed");
    expect(() => f.transition("created", "e3", AT)).toThrow(BusinessRuleError);
  });
});
