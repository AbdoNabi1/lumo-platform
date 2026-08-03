import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Shipment } from "./shipment";
import { Carrier, CarrierService } from "./value-objects/carrier";
import { ShipmentPackage } from "./value-objects/shipment-package";
import { ShippingLabel } from "./value-objects/shipping-label";
import { TrackingNumber } from "./value-objects/tracking-number";

const AT = new Date("2026-07-12T00:00:00.000Z");

function pkg(): ShipmentPackage {
  const r = ShipmentPackage.create("pkg-1", ["p1"], 500);
  if (!r.ok) throw new Error("fixture");
  return r.value;
}

function carrier(): Carrier {
  const r = Carrier.create("ups");
  if (!r.ok) throw new Error("fixture");
  return r.value;
}

function service(): CarrierService {
  const r = CarrierService.create("ground");
  if (!r.ok) throw new Error("fixture");
  return r.value;
}

function shipment(): Shipment {
  const s = Shipment.create(
    UniqueEntityId.from("s1"),
    { fulfillmentRef: "f1", orderRef: "o1", carrier: carrier(), service: service(), packages: [pkg()] },
    "e0",
    AT,
  );
  s.pullDomainEvents();
  return s;
}

describe("Shipment", () => {
  it("is created and emits shipping.shipment.created", () => {
    const s = Shipment.create(
      UniqueEntityId.from("s"),
      { fulfillmentRef: "f1", orderRef: "o1", carrier: carrier(), service: service(), packages: [pkg()] },
      "e0",
      AT,
    );
    expect(s.status.value).toBe("created");
    const events = s.pullDomainEvents();
    expect(events.at(-1)?.eventName).toBe("shipping.shipment.transitioned");
    expect(() =>
      Shipment.create(UniqueEntityId.from("x"), { fulfillmentRef: "f1", orderRef: "o1", carrier: carrier(), service: service(), packages: [] }, "e", AT),
    ).toThrow(BusinessRuleError);
  });

  it("walks the happy path label → carrier → transit → delivered", () => {
    const s = shipment();
    const label = ShippingLabel.create("lbl_1", "TRK1", "pdf");
    if (!label.ok) throw new Error("fixture");
    const tracking = TrackingNumber.create("TRK1");
    if (!tracking.ok) throw new Error("fixture");

    s.createLabel(label.value, tracking.value, "e1", AT);
    expect(s.status.value).toBe("label_created");
    expect(s.label?.labelId).toBe("lbl_1");
    expect(s.trackingNumber?.value).toBe("TRK1");

    s.markCarrierAccepted("e2", AT);
    s.markInTransit("e3", AT);
    s.addTrackingEvent("in_transit", "e4", AT, { location: "hub-1" });
    s.markOutForDelivery("e5", AT);
    s.markDelivered("e6", AT);

    expect(s.status.value).toBe("delivered");
    expect(s.deliveredAt).toEqual(AT);
    expect(s.trackingEvents.length).toBeGreaterThan(0);
    expect(s.attempts.length).toBeGreaterThan(5);
  });

  it("emits the varying canonical event names per fact", () => {
    const s = shipment();
    const label = ShippingLabel.create("lbl_1", "TRK1");
    const tracking = TrackingNumber.create("TRK1");
    if (!label.ok || !tracking.ok) throw new Error("fixture");
    s.createLabel(label.value, tracking.value, "e1", AT);
    s.markCarrierRejected("e2", AT);
    const names = s.pullDomainEvents().map((e) => (e as unknown as { data: { event: string } }).data.event);
    expect(names).toContain("shipping.label.created");
    expect(names).toContain("shipping.carrier.rejected");
  });

  it("rejects an invalid transition (delivered from created)", () => {
    const s = shipment();
    expect(() => s.transition("delivered", "e", AT)).toThrow(BusinessRuleError);
  });

  it("retries a recoverable shipment and refuses retry from a healthy state", () => {
    const s = shipment();
    expect(() => s.retry("e", AT)).toThrow(BusinessRuleError); // created is not recoverable
    s.raiseException("e1", AT);
    s.retry("e2", AT);
    expect(s.status.value).toBe("in_transit");
  });

  it("cancels then closes", () => {
    const s = shipment();
    s.cancel("e1", AT);
    expect(s.status.value).toBe("cancelled");
    s.close("e2", AT);
    expect(s.status.value).toBe("closed");
    expect(() => s.transition("created", "e3", AT)).toThrow(BusinessRuleError);
  });
});
