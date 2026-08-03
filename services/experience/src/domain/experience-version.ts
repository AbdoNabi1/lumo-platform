import { Entity, type UniqueEntityId } from "@platform/domain";
import { Canvas } from "./value-objects/canvas";

interface ExperienceVersionProps {
  readonly versionNumber: number;
  readonly canvas: Canvas;
  readonly note: string;
  readonly authorRef: string;
  readonly createdAt: Date;
}

/** An append-only snapshot of an experience's canvas — the version history that powers rollback + live editing. */
export class ExperienceVersion extends Entity<ExperienceVersionProps> {
  static create(id: UniqueEntityId, versionNumber: number, canvas: Canvas, note: string, authorRef: string, createdAt: Date): ExperienceVersion {
    return new ExperienceVersion({ versionNumber, canvas: Canvas.from(canvas.toJSON()), note, authorRef, createdAt }, id);
  }

  get versionNumber(): number { return this.props.versionNumber; }
  get canvas(): Canvas { return this.props.canvas; }
  get note(): string { return this.props.note; }
  get authorRef(): string { return this.props.authorRef; }
  get createdAt(): Date { return this.props.createdAt; }
}
