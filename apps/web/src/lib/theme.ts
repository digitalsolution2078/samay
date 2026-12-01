import { tokens } from '@samay/core';

/**
 * CSS custom properties generated from @samay/core design tokens — the single source of truth.
 * Brand colours there are PROVISIONAL; changing `palette.brand` in tokens.ts re-themes the web app.
 */
const kebab = (k: string) => k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

export function themeVars(theme: tokens.ThemeColors): string {
  return Object.entries(theme)
    .map(([k, v]) => `--s-${kebab(k)}:${v};`)
    .join('');
}

function paletteVars(): string {
  const out: string[] = [];
  for (const [shade, v] of Object.entries(tokens.palette.brand)) out.push(`--s-brand-${shade}:${v};`);
  for (const [shade, v] of Object.entries(tokens.palette.accent)) out.push(`--s-accent-${shade}:${v};`);
  out.push(`--s-radius-sm:${tokens.radius.sm}px;--s-radius-md:${tokens.radius.md}px;--s-radius-lg:${tokens.radius.lg}px;--s-radius-xl:${tokens.radius.xl}px;`);
  out.push(`--s-touch:${tokens.minTouchTarget}px;`);
  return out.join('');
}

/** Stylesheet text injected in the root layout: light by default, dark via OS setting or explicit choice. */
export function themeCss(): string {
  const light = themeVars(tokens.lightTheme);
  const dark = themeVars(tokens.darkTheme);
  return [
    `:root{${paletteVars()}${light}color-scheme:light;}`,
    `@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${dark}color-scheme:dark;}}`,
    `:root[data-theme="dark"]{${dark}color-scheme:dark;}`,
  ].join('\n');
}

export const BRAND_IS_PROVISIONAL = tokens.BRAND_IS_PROVISIONAL;
