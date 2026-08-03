import { AggregateRoot, type UniqueEntityId } from "@platform/domain";

interface CostCenterProps {
  code: string;
  name: string;
  active: boolean;
}

/** A dimension for attributing expenses/postings (e.g. Marketing, Warehouse-A). Reference data. */
export class CostCenter extends AggregateRoot<CostCenterProps> {
  static create(id: UniqueEntityId, code: string, name: string): CostCenter {
    return new CostCenter({ code, name, active: true }, id);
  }

  static reconstitute(
    id: UniqueEntityId,
    props: { code: string; name: string; active: boolean; version: number },
  ): CostCenter {
    return new CostCenter({ code: props.code, name: props.name, active: props.active }, id, props.version);
  }

  deactivate(): void {
    this.props.active = false;
  }

  get code(): string {
    return this.props.code;
  }

  get name(): string {
    return this.props.name;
  }

  get active(): boolean {
    return this.props.active;
  }
}
