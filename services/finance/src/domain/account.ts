import { AggregateRoot, type UniqueEntityId } from "@platform/domain";
import type { AccountType } from "./value-objects/account-type";
import type { Currency } from "./value-objects/currency";

interface AccountProps {
  code: string;
  name: string;
  readonly type: AccountType;
  readonly currency: Currency;
  active: boolean;
}

export interface NewAccount {
  readonly code: string;
  readonly name: string;
  readonly type: AccountType;
  readonly currency: Currency;
}

/**
 * A chart-of-accounts entry — reference data the ledger posts against by bare id (ADR-0001). The
 * account carries no balance: balances are derived from the append-only ledger (a read model), so
 * account state never encodes financial history. Type is immutable (re-typing an account would
 * rewrite the meaning of its posted history); name/active may change going forward.
 */
export class Account extends AggregateRoot<AccountProps> {
  static create(id: UniqueEntityId, props: NewAccount): Account {
    return new Account(
      { code: props.code, name: props.name, type: props.type, currency: props.currency, active: true },
      id,
    );
  }

  static reconstitute(
    id: UniqueEntityId,
    props: { code: string; name: string; type: AccountType; currency: Currency; active: boolean; version: number },
  ): Account {
    return new Account(
      { code: props.code, name: props.name, type: props.type, currency: props.currency, active: props.active },
      id,
      props.version,
    );
  }

  rename(name: string): void {
    this.props.name = name;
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

  get type(): AccountType {
    return this.props.type;
  }

  get currency(): Currency {
    return this.props.currency;
  }

  get active(): boolean {
    return this.props.active;
  }
}
