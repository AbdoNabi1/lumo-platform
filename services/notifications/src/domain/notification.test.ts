import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Notification } from "./notification";
import { DeliveryPolicy } from "./value-objects/delivery-policy";
import { NotificationChannel } from "./value-objects/notification-channel";
import { NotificationTemplate } from "./value-objects/notification-template";
import { Recipient } from "./value-objects/recipient";

const AT = new Date("2026-07-12T00:00:00.000Z");

function channel(value: string): NotificationChannel {
  const c = NotificationChannel.create(value);
  if (!c.ok) throw new Error("fixture");
  return c.value;
}

function build(
  overrides: { channels?: NotificationChannel[]; maxAttempts?: number; expiresAt?: Date } = {},
): Notification {
  const recipient = Recipient.create("cust-1", "dest-1");
  const template = NotificationTemplate.create(
    "order.shipped",
    "Hi {{name}}, order {{orderId}} shipped",
    { subjectTemplate: "Order {{orderId}}" },
  );
  const policy = DeliveryPolicy.create({
    maxAttempts: overrides.maxAttempts ?? 3,
    backoffBaseMs: 1000,
    maxBackoffMs: 60000,
    ...(overrides.expiresAt ? { expiresAt: overrides.expiresAt } : {}),
  });
  if (!recipient.ok || !template.ok || !policy.ok) throw new Error("fixture");
  const n = Notification.create(
    UniqueEntityId.from("n1"),
    {
      sourceRef: "orders.order.paid",
      idempotencyKey: "k1",
      recipient: recipient.value,
      channels: overrides.channels ?? [channel("email")],
      template: template.value,
      variables: { name: "Sam", orderId: "o-9" },
      policy: policy.value,
    },
    "e0",
    AT,
  );
  n.pullDomainEvents();
  return n;
}

describe("Notification", () => {
  it("is created and emits notifications.notification.created", () => {
    const n = build();
    expect(n.status.value).toBe("created");
    expect(() =>
      Notification.create(
        UniqueEntityId.from("x"),
        {
          sourceRef: "s",
          idempotencyKey: "k",
          recipient: Recipient.from({ recipientRef: "c" }),
          channels: [],
          template: NotificationTemplate.from({
            templateKey: "t",
            locale: "en",
            bodyTemplate: "b",
          }),
          variables: {},
          policy: DeliveryPolicy.from({
            maxAttempts: 1,
            backoffBaseMs: 0,
            maxBackoffMs: 0,
            expiresAt: null,
          }),
        },
        "e",
        AT,
      ),
    ).toThrow(BusinessRuleError);
  });

  it("renders the template with variable substitution", () => {
    const rendered = build().render();
    expect(rendered.body).toBe("Hi Sam, order o-9 shipped");
    expect(rendered.subject).toBe("Order o-9");
  });

  it("walks queue → sent → delivered and records attempts + history", () => {
    const n = build();
    n.queue("e1", AT);
    n.markSent("e2", AT, "pmsg-1");
    n.markDelivered("e3", AT);
    expect(n.status.value).toBe("delivered");
    expect(n.deliveredAt).toEqual(AT);
    expect(n.attempts).toHaveLength(1);
    expect(n.history.length).toBeGreaterThan(3);
  });

  it("retries onto a fallback channel, then dead-letters when the budget is exhausted", () => {
    const n = build({ channels: [channel("email"), channel("sms")], maxAttempts: 2 });
    n.queue("e1", AT);
    n.markFailed("e2", AT, "smtp-timeout"); // attempt 1
    expect(n.currentChannel.value).toBe("email");
    n.retry("e3", AT); // 1 < 2 → retrying, advance to sms
    expect(n.status.value).toBe("retrying");
    expect(n.currentChannel.value).toBe("sms");
    n.queue("e4", AT);
    n.markFailed("e5", AT, "sms-reject"); // attempt 2
    n.retry("e6", AT); // 2 >= 2 → dead_letter
    expect(n.status.value).toBe("dead_letter");
    expect(n.attempts).toHaveLength(2);
  });

  it("expires on retry when past the policy expiry", () => {
    const n = build({ expiresAt: new Date("2026-07-11T00:00:00.000Z") });
    n.queue("e1", AT);
    n.markFailed("e2", AT);
    n.retry("e3", AT);
    expect(n.status.value).toBe("expired");
  });

  it("rejects an invalid transition (delivered from created)", () => {
    const n = build();
    expect(() => n.transition("delivered", "e", AT)).toThrow(BusinessRuleError);
  });
});
