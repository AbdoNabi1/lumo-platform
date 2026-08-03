import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Experience } from "./experience";
import { Canvas, type CanvasShape } from "./value-objects/canvas";

const AT = new Date("2026-07-13T00:00:00.000Z");

function canvasShape(componentRef: string): CanvasShape {
  return {
    sections: [
      {
        sectionKey: "hero",
        visible: true,
        locked: false,
        slots: [
          {
            slotKey: "main",
            instances: [
              { instanceId: "i1", componentRef, props: { headline: "Hi" }, contentRef: "block:welcome", visible: true, locked: false, responsive: {}, children: [{ instanceId: "i1a", componentRef: "button", props: {}, contentRef: null, visible: true, locked: false, responsive: {}, children: [] }] },
            ],
          },
        ],
      },
    ],
    breakpoints: { mobile: "1col" },
  };
}

function experience(): Experience {
  const canvas = Canvas.create(canvasShape("hero"));
  if (!canvas.ok) throw new Error("fixture");
  const e = Experience.create(UniqueEntityId.from("x1"), { key: "home", name: "Home", experienceType: "landing", canvas: canvas.value, themeRef: "theme:storefront" }, "e0", AT);
  e.pullDomainEvents();
  return e;
}

describe("Canvas", () => {
  it("counts nested instances and collects component/content refs", () => {
    const c = Canvas.create(canvasShape("hero"));
    if (!c.ok) throw new Error("fixture");
    expect(c.value.instanceCount).toBe(2); // hero + nested button
    expect(c.value.componentRefs).toEqual(expect.arrayContaining(["hero", "button"]));
    expect(c.value.contentRefs).toContain("block:welcome");
  });

  it("rejects duplicate section keys", () => {
    const shape = canvasShape("hero");
    const dup: CanvasShape = { sections: [...shape.sections, ...shape.sections], breakpoints: {} };
    expect(Canvas.create(dup).ok).toBe(false);
  });
});

describe("Experience", () => {
  it("is created draft at version 1 and references theme by ref", () => {
    const e = experience();
    expect(e.status.value).toBe("draft");
    expect(e.currentVersionNumber).toBe(1);
    expect(e.themeRef).toBe("theme:storefront");
  });

  it("edit unpublishes and appends a version; publish is idempotent", () => {
    const e = experience();
    e.publish("e1", AT);
    expect(e.status.value).toBe("published");
    e.pullDomainEvents();
    e.publish("e2", AT);
    expect(e.pullDomainEvents()).toHaveLength(0); // idempotent
    const c2 = Canvas.create(canvasShape("banner"));
    if (!c2.ok) throw new Error("fixture");
    e.editCanvas(c2.value, "author", "edit", "e3", AT);
    expect(e.status.value).toBe("draft");
    expect(e.currentVersionNumber).toBe(2);
  });

  it("rolls back to an earlier canvas version", () => {
    const e = experience();
    const c2 = Canvas.create(canvasShape("banner"));
    if (!c2.ok) throw new Error("fixture");
    e.editCanvas(c2.value, "author", "edit", "e1", AT);
    e.rollback(1, "author", "e2", AT);
    expect(e.canvas.componentRefs).toContain("hero");
    expect(e.currentVersionNumber).toBe(3);
    expect(() => e.rollback(99, "author", "e3", AT)).toThrow(BusinessRuleError);
  });
});
