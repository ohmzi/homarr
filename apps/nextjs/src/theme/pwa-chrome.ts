import type { ColorScheme } from "@homarr/definitions";

/**
 * Page backgrounds painted before the theme loads.
 * Keep in sync with apps/nextjs/src/styles/color-scheme.scss.
 * Custom appearance themes are intentionally ignored: PWA chrome follows the colour scheme only.
 */
export const pwaPageBackground = {
  // The Ohmz brand canvases (--ohmz-l-canvas / --ohmz-canvas). They must match the Mantine body
  // colour exactly, or a page shorter than the viewport shows a seam where <html> takes over.
  light: "#faf9f7",
  dark: "#1a1917",
} as const;

export const pwaViewportThemeColor = [
  { media: "(prefers-color-scheme: light)", color: pwaPageBackground.light },
  { media: "(prefers-color-scheme: dark)", color: pwaPageBackground.dark },
] as const;

/** Static manifest colour. Auto uses the light page background, matching the CSS default before the media query. */
export const pwaManifestChromeColor = (defaultColorScheme: ColorScheme) =>
  defaultColorScheme === "dark" ? pwaPageBackground.dark : pwaPageBackground.light;
