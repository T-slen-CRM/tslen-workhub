import { themeQuartz } from 'ag-grid-community';

/**
 * ag-Grid Theming API parameters, read from the Material 3 tokens (ADR 0002).
 * The tokens are `light-dark()` values, so tables follow the light/dark
 * scheme automatically, with no separate dark theme.
 */
export const APP_GRID_THEME_PARAMS = {
  // Quartz otherwise sets color-scheme: light on the grid, which pins the
  // light-dark() tokens to their light values even in dark mode.
  browserColorScheme: 'inherit',
  fontFamily: 'inherit',
  fontSize: 13,
  backgroundColor: 'var(--mat-sys-surface)',
  foregroundColor: 'var(--mat-sys-on-surface)',
  accentColor: 'var(--mat-sys-primary)',
  borderColor: 'var(--mat-sys-outline-variant)',
  chromeBackgroundColor: 'var(--mat-sys-surface-container-low)',
  headerBackgroundColor: 'var(--mat-sys-surface-container-low)',
  headerTextColor: 'var(--mat-sys-on-surface-variant)',
  oddRowBackgroundColor: 'var(--mat-sys-surface)',
  rowHoverColor: 'color-mix(in srgb, var(--mat-sys-on-surface) 5%, transparent)',
  selectedRowBackgroundColor: 'var(--mat-sys-secondary-container)',
  wrapperBorderRadius: 12,
  spacing: 6,
} as const;

/** The one grid theme, shared by app-ag-grid-table and any direct grid. */
export const APP_GRID_THEME = themeQuartz.withParams(APP_GRID_THEME_PARAMS);
