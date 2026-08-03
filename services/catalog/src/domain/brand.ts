import { AggregateRoot, type UniqueEntityId } from "@platform/domain";
import { BrandCreated } from "./events/brand-created.event";
import { BrandDeleted } from "./events/brand-deleted.event";
import { BrandUpdated } from "./events/brand-updated.event";
import type { MediaRef } from "./value-objects/media-ref";
import type { Slug } from "./value-objects/slug";

interface BrandProps {
  name: string;
  slug: Slug;
  logo?: MediaRef;
}

export interface NewBrand {
  readonly name: string;
  readonly slug: Slug;
  readonly logo?: MediaRef;
}

/** Catalog brand aggregate (Sprint 1). Referenced by products via {@link BrandRef}. */
export class Brand extends AggregateRoot<BrandProps> {
  static create(id: UniqueEntityId, props: NewBrand, eventId: string, occurredAt: Date): Brand {
    const brand = new Brand({ name: props.name, slug: props.slug, logo: props.logo }, id);
    brand.addDomainEvent(
      new BrandCreated(
        { eventId, aggregateId: id, occurredAt },
        {
          name: props.name,
          slug: props.slug.value,
        },
      ),
    );
    return brand;
  }

  /** Rebuilds a persisted brand - no events, persisted `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    name: string,
    slug: Slug,
    logo: MediaRef | undefined,
    version: number,
  ): Brand {
    return new Brand({ name, slug, logo }, id, version);
  }

  update(
    name: string,
    slug: Slug,
    logo: MediaRef | undefined,
    eventId: string,
    occurredAt: Date,
  ): void {
    this.props.name = name;
    this.props.slug = slug;
    this.props.logo = logo;
    this.addDomainEvent(
      new BrandUpdated({ eventId, aggregateId: this.id, occurredAt }, { name, slug: slug.value }),
    );
  }

  /** Marks the brand deleted (soft-delete is a persistence concern; this only raises the event). */
  delete(eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new BrandDeleted(
        { eventId, aggregateId: this.id, occurredAt },
        { slug: this.props.slug.value },
      ),
    );
  }

  get name(): string {
    return this.props.name;
  }

  get slug(): Slug {
    return this.props.slug;
  }

  get logo(): MediaRef | undefined {
    return this.props.logo;
  }
}
