import { AggregateRoot, type UniqueEntityId } from "@platform/domain";

/** Built-in expense categories; merchants may also create custom ones (`custom = true`). */
export type BuiltInExpenseCategory =
  | "marketing"
  | "operations"
  | "shipping"
  | "payroll"
  | "office"
  | "software"
  | "ai";

interface ExpenseCategoryProps {
  code: string;
  name: string;
  readonly custom: boolean;
}

/** A category expenses are booked under (merchant may create unlimited custom categories). */
export class ExpenseCategory extends AggregateRoot<ExpenseCategoryProps> {
  static create(id: UniqueEntityId, code: string, name: string, custom = false): ExpenseCategory {
    return new ExpenseCategory({ code, name, custom }, id);
  }

  static reconstitute(
    id: UniqueEntityId,
    props: { code: string; name: string; custom: boolean; version: number },
  ): ExpenseCategory {
    return new ExpenseCategory({ code: props.code, name: props.name, custom: props.custom }, id, props.version);
  }

  get code(): string {
    return this.props.code;
  }

  get name(): string {
    return this.props.name;
  }

  get custom(): boolean {
    return this.props.custom;
  }
}
