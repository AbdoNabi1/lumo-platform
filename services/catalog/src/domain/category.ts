import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { CategoryCreated } from "./events/category-created.event";
import { CategoryDeleted } from "./events/category-deleted.event";
import { CategoryMoved } from "./events/category-moved.event";
import type { CategoryRef } from "./value-objects/category-ref";
import type { Slug } from "./value-objects/slug";

interface CategoryProps {
  name: string;
  slug: Slug;
  parent?: CategoryRef;
}

export interface NewCategory {
  readonly name: string;
  readonly slug: Slug;
  readonly parent?: CategoryRef;
}

/**
 * Catalog category aggregate. Categories form a tree via a bare parent id ({@link CategoryRef},
 * ADR-0001). The aggregate guards self-parenting; full acyclicity (walking ancestors) is enforced
 * by the move use case which has repository access.
 */
export class Category extends AggregateRoot<CategoryProps> {
  static create(id: UniqueEntityId, props: NewCategory, eventId: string, occurredAt: Date): Category {
    if (props.parent && props.parent.value === id.toString()) {
      throw new BusinessRuleError("A category cannot be its own parent");
    }
    const category = new Category({ name: props.name, slug: props.slug, parent: props.parent }, id);
    category.addDomainEvent(
      new CategoryCreated({ eventId, aggregateId: id, occurredAt }, {
        name: props.name,
        slug: props.slug.value,
        parentId: props.parent?.value ?? null,
      }),
    );
    return category;
  }

  /**
   * Rebuilds a persisted category - no events, persisted `version` carried (ADR-0003, G-12).
   * `parent` is a trailing optional so existing reconstitution call sites remain valid until the
   * persistence mappers are extended.
   */
  static reconstitute(
    id: UniqueEntityId,
    name: string,
    slug: Slug,
    version: number,
    parent?: CategoryRef,
  ): Category {
    return new Category({ name, slug, parent }, id, version);
  }

  /** Re-parents the category (or promotes it to a root when `parent` is undefined). */
  moveTo(parent: CategoryRef | undefined, eventId: string, occurredAt: Date): void {
    if (parent && parent.value === this.id.toString()) {
      throw new BusinessRuleError("A category cannot be its own parent");
    }
    this.props.parent = parent;
    this.addDomainEvent(
      new CategoryMoved({ eventId, aggregateId: this.id, occurredAt }, {
        parentId: parent?.value ?? null,
      }),
    );
  }

  /** Marks the category deleted (soft-delete is a persistence concern; this only raises the event). */
  delete(eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new CategoryDeleted({ eventId, aggregateId: this.id, occurredAt }, { slug: this.props.slug.value }),
    );
  }

  get name(): string {
    return this.props.name;
  }

  get slug(): Slug {
    return this.props.slug;
  }

  get parent(): CategoryRef | undefined {
    return this.props.parent;
  }
}
