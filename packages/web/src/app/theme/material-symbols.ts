import { EnvironmentProviders, inject, provideAppInitializer } from '@angular/core';
import { MatIconRegistry } from '@angular/material/icon';

/**
 * Point <mat-icon> ligatures at the self-hosted Material Symbols Outlined
 * font (loaded from the `material-symbols` package via angular.json) instead
 * of the old Material Icons web font (ADR 0002). Symbols covers the Material
 * Icons ligature names, so existing <mat-icon>name</mat-icon> keeps working.
 */
export function provideMaterialSymbols(): EnvironmentProviders {
  return provideAppInitializer(() => {
    inject(MatIconRegistry).setDefaultFontSetClass('material-symbols-outlined');
  });
}
