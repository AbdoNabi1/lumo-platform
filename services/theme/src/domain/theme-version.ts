import { Entity, type UniqueEntityId } from "@platform/domain";
import { ThemeVariables } from "./value-objects/theme-variables";

interface ThemeVersionProps {
  readonly versionNumber: number;
  readonly variables: ThemeVariables;
  readonly note: string;
  readonly createdAt: Date;
}

/** An append-only snapshot of a theme's variables — the version history that powers theme rollback. */
export class ThemeVersion extends Entity<ThemeVersionProps> {
  static create(id: UniqueEntityId, versionNumber: number, variables: ThemeVariables, note: string, createdAt: Date): ThemeVersion {
    return new ThemeVersion({ versionNumber, variables: ThemeVariables.from(variables.toJSON()), note, createdAt }, id);
  }

  get versionNumber(): number { return this.props.versionNumber; }
  get variables(): ThemeVariables { return this.props.variables; }
  get note(): string { return this.props.note; }
  get createdAt(): Date { return this.props.createdAt; }
}
