import type { Theme } from "./theme";

/** Persistence port for {@link Theme}. */
export interface ThemeRepository {
  save(theme: Theme, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Theme | null>;
  findByName(name: string, tx?: unknown): Promise<Theme | null>;
}
