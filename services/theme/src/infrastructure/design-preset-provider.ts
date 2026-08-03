import type { ThemePresetProvider } from "../application/theme-preset.port";
import type { ThemeMode } from "../domain/theme";
import type { ThemeVariables } from "../domain/value-objects/theme-variables";
import { designTokenPreset } from "./design-token-presets";

/** Production `ThemePresetProvider` — seeds themes from the frozen `@platform/design` tokens (Rule 1 reuse). */
export class DesignTokenPresetProvider implements ThemePresetProvider {
  preset(mode: ThemeMode): ThemeVariables {
    return designTokenPreset(mode);
  }
}
