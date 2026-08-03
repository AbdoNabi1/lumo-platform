import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { MediaLibraryChanged, type MediaLibraryEventName } from "./events/media-library-changed.event";

export type FolderStatus = "active" | "archived";

interface FolderProps {
  readonly key: string;
  name: string;
  parentRef: string | null;
  status: FolderStatus;
}

/** A media folder — the hierarchy that organizes library assets. Owns organization only (never stores files). */
export class Folder extends AggregateRoot<FolderProps> {
  static create(id: UniqueEntityId, key: string, name: string, parentRef: string | null, eventId: string, occurredAt: Date): Folder {
    if (key.trim().length === 0) throw new BusinessRuleError("A folder needs a key");
    if (name.trim().length === 0) throw new BusinessRuleError("A folder needs a name");
    const folder = new Folder({ key: key.trim(), name: name.trim(), parentRef: parentRef?.trim() ?? null, status: "active" }, id);
    folder.emit("media.folder.created", eventId, occurredAt);
    return folder;
  }

  static reconstitute(id: UniqueEntityId, base: { readonly key: string; readonly name: string; readonly parentRef: string | null; readonly status: FolderStatus; readonly version: number }): Folder {
    return new Folder({ key: base.key, name: base.name, parentRef: base.parentRef, status: base.status }, id, base.version);
  }

  rename(name: string, eventId: string, occurredAt: Date): void {
    if (name.trim().length === 0) throw new BusinessRuleError("A folder needs a name");
    this.props.name = name.trim();
    this.emit("media.folder.renamed", eventId, occurredAt);
  }

  moveTo(parentRef: string | null, eventId: string, occurredAt: Date): void {
    if (parentRef !== null && parentRef.trim() === this.props.key) throw new BusinessRuleError("A folder cannot be its own parent");
    this.props.parentRef = parentRef?.trim() ?? null;
    this.emit("media.folder.moved", eventId, occurredAt);
  }

  archive(eventId: string, occurredAt: Date): void {
    if (this.props.status === "archived") throw new BusinessRuleError("Folder is already archived");
    this.props.status = "archived";
    this.emit("media.folder.archived", eventId, occurredAt);
  }

  get key(): string { return this.props.key; }
  get name(): string { return this.props.name; }
  get parentRef(): string | null { return this.props.parentRef; }
  get status(): FolderStatus { return this.props.status; }

  private emit(event: MediaLibraryEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new MediaLibraryChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "folder", key: this.props.key, event, status: this.props.status }));
  }
}
