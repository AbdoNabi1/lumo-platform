import type { ThemeMode } from "../domain/theme";
import type { ThemeVariables } from "../domain/value-objects/theme-variables";

/**
 * Outbound port (hexagonal) supplying a theme's starting variables for a mode. The production adapter reads the
 * frozen `@platform/design` tokens (Rule 1 — reuse the Design System, never duplicate it); tests can stub it.
 */
export interface ThemePresetProvider {
  preset(mode: ThemeMode): ThemeVariables;
}
