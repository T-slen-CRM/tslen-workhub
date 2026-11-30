import { TestBed } from '@angular/core/testing';
import { ApplicationInitStatus } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { MatIconRegistry } from '@angular/material/icon';
import { provideMaterialSymbols } from './material-symbols';

describe('provideMaterialSymbols', () => {
  it('makes <mat-icon> ligatures render with the self-hosted Material Symbols font', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideMaterialSymbols()] });
    await TestBed.inject(ApplicationInitStatus).donePromise;

    expect(TestBed.inject(MatIconRegistry).getDefaultFontSetClass()).toEqual(['material-symbols-outlined']);
  });
});
