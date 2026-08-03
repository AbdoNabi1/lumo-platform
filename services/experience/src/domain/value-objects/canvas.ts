import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

/**
 * A component instance placed on the canvas. References a component definition, content and theme variable
 * overrides BY REF only (Components own the contract, Content owns content, Theme owns appearance). Instances nest
 * recursively (group/nest in the visual builder). `visible`/`locked` back the builder's hide/lock; `responsive`
 * holds per-breakpoint overrides (desktop/tablet/mobile).
 */
export interface ComponentInstanceShape {
  readonly instanceId: string;
  readonly componentRef: string;
  readonly props: Readonly<Record<string, string>>;
  readonly contentRef: string | null;
  readonly visible: boolean;
  readonly locked: boolean;
  readonly responsive: Readonly<Record<string, string>>;
  readonly children: readonly ComponentInstanceShape[];
}

export interface SlotShape {
  readonly slotKey: string;
  readonly instances: readonly ComponentInstanceShape[];
}

export interface SectionShape {
  readonly sectionKey: string;
  readonly visible: boolean;
  readonly locked: boolean;
  readonly slots: readonly SlotShape[];
}

export interface CanvasShape {
  readonly sections: readonly SectionShape[];
  /** Canvas-level responsive settings per breakpoint (desktop/tablet/mobile). */
  readonly breakpoints: Readonly<Record<string, string>>;
}

function cloneInstance(i: ComponentInstanceShape): ComponentInstanceShape {
  return { instanceId: i.instanceId, componentRef: i.componentRef, props: { ...i.props }, contentRef: i.contentRef ?? null, visible: i.visible !== false, locked: i.locked === true, responsive: { ...(i.responsive ?? {}) }, children: (i.children ?? []).map(cloneInstance) };
}

function cloneSlot(s: SlotShape): SlotShape {
  return { slotKey: s.slotKey, instances: (s.instances ?? []).map(cloneInstance) };
}

function cloneSection(s: SectionShape): SectionShape {
  return { sectionKey: s.sectionKey, visible: s.visible !== false, locked: s.locked === true, slots: (s.slots ?? []).map(cloneSlot) };
}

function collectRefs(instances: readonly ComponentInstanceShape[], componentRefs: Set<string>, contentRefs: Set<string>): void {
  for (const i of instances) {
    componentRefs.add(i.componentRef);
    if (i.contentRef !== null && i.contentRef !== undefined) contentRefs.add(i.contentRef);
    collectRefs(i.children ?? [], componentRefs, contentRefs);
  }
}

/**
 * The layout tree of an experience: Sections → Slots → (nested) ComponentInstances plus canvas breakpoints. This
 * is what the visual builder edits (drag/drop/resize/duplicate/hide/lock/group/nest/move/copy/paste all reduce to
 * producing a new, validated Canvas). Immutable — every edit replaces the whole canvas and appends a version.
 */
export class Canvas extends ValueObject<CanvasShape> {
  static empty(): Canvas {
    return new Canvas({ sections: [], breakpoints: {} });
  }

  static create(shape: CanvasShape): Result<Canvas, ValidationError> {
    const sectionKeys = new Set<string>();
    for (const section of shape.sections ?? []) {
      if (section.sectionKey.trim().length === 0) return err(new ValidationError("Invalid canvas", [{ field: "sectionKey", message: "required" }]));
      if (sectionKeys.has(section.sectionKey)) return err(new ValidationError("Invalid canvas", [{ field: "sectionKey", message: `duplicate section "${section.sectionKey}"` }]));
      sectionKeys.add(section.sectionKey);
      const slotKeys = new Set<string>();
      for (const slot of section.slots ?? []) {
        if (slotKeys.has(slot.slotKey)) return err(new ValidationError("Invalid canvas", [{ field: "slotKey", message: `duplicate slot "${slot.slotKey}" in section "${section.sectionKey}"` }]));
        slotKeys.add(slot.slotKey);
        for (const inst of slot.instances ?? []) {
          if (inst.instanceId.trim().length === 0 || inst.componentRef.trim().length === 0) return err(new ValidationError("Invalid canvas", [{ field: "instance", message: "instanceId and componentRef are required" }]));
        }
      }
    }
    return ok(new Canvas({ sections: (shape.sections ?? []).map(cloneSection), breakpoints: { ...(shape.breakpoints ?? {}) } }));
  }

  static from(shape: CanvasShape): Canvas {
    return new Canvas({ sections: (shape.sections ?? []).map(cloneSection), breakpoints: { ...(shape.breakpoints ?? {}) } });
  }

  get sections(): readonly SectionShape[] { return this.props.sections; }
  get breakpoints(): Readonly<Record<string, string>> { return this.props.breakpoints; }

  /** Total number of component instances across the whole tree (including nested). */
  get instanceCount(): number {
    const count = (instances: readonly ComponentInstanceShape[]): number => instances.reduce((n, i) => n + 1 + count(i.children ?? []), 0);
    return this.props.sections.reduce((n, s) => n + s.slots.reduce((m, sl) => m + count(sl.instances), 0), 0);
  }

  /** Distinct component definition refs used by the canvas (for compatibility checks / usage recording). */
  get componentRefs(): readonly string[] {
    const componentRefs = new Set<string>();
    const contentRefs = new Set<string>();
    for (const s of this.props.sections) for (const sl of s.slots) collectRefs(sl.instances, componentRefs, contentRefs);
    return [...componentRefs];
  }

  /** Distinct content block refs used by the canvas. */
  get contentRefs(): readonly string[] {
    const componentRefs = new Set<string>();
    const contentRefs = new Set<string>();
    for (const s of this.props.sections) for (const sl of s.slots) collectRefs(sl.instances, componentRefs, contentRefs);
    return [...contentRefs];
  }

  toJSON(): CanvasShape {
    return { sections: this.props.sections.map(cloneSection), breakpoints: { ...this.props.breakpoints } };
  }
}
