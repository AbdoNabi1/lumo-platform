import { breakpoints, colors, radii, shadows, typography } from "@platform/design";
import { ThemeVariables } from "../domain/value-objects/theme-variables";
import type { ThemeMode } from "../domain/theme";

/**
 * Builds a theme preset's variables from the FROZEN `@platform/design` tokens (Rule 1 — reuse, never duplicate
 * the Design System). Light/dark seed from the corresponding token palette; `custom` starts from light. Merchants
 * then override on top. This is the only place design tokens enter the Theme context, and it only READS them.
 */
export function designTokenPreset(mode: ThemeMode): ThemeVariables {
  const palette = mode === "dark" ? colors.dark : colors.light;
  return ThemeVariables.create({
    colors: { ...palette },
    typography: {
      fontSans: typography.fontSans,
      fontMono: typography.fontMono,
      lineHeight: String(typography.lineHeight),
      weightRegular: String(typography.weights.regular),
      weightMedium: String(typography.weights.medium),
      ...Object.fromEntries(Object.entries(typography.sizes).map(([k, v]) => [`size-${k}`, v])),
    },
    spacing: { ...breakpoints },
    radius: { ...radii },
    shadows: { ...shadows },
    animations: {},
  });
}

/** The preset names the Theme System ships (each backed by design tokens). */
export const THEME_PRESETS: readonly ThemeMode[] = ["light", "dark", "custom"];
