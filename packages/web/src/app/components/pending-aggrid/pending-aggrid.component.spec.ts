import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';

import { PendingAggridComponent } from './pending-aggrid.component';
import { DataService } from '../../services/data.service';
import { LanguageService } from '../../language/language.service';

describe('PendingAggridComponent', () => {
  function render() {
    TestBed.configureTestingModule({
      declarations: [PendingAggridComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: DataService, useValue: { getObservableData: () => of([]) } },
        {
          provide: LanguageService,
          useValue: { currentLang: 'en', onLangChange: new Subject(), get: () => of({}) },
        },
      ],
    });
    const fixture = TestBed.createComponent(PendingAggridComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  // Every table goes through app-ag-grid-table, so it picks up the shared
  // Theming API theme (ADR 0002); a raw <ag-grid-angular> here was the one
  // grid still depending on the legacy ag-theme-material CSS.
  it('renders through the shared app-ag-grid-table, not a raw ag-grid-angular', () => {
    const el = render();
    expect(el.querySelector('app-ag-grid-table')).not.toBeNull();
    expect(el.querySelector('ag-grid-angular')).toBeNull();
  });

  it('keeps its flexible, sortable, filterable columns fitted to the width', () => {
    const table = render().querySelector('app-ag-grid-table') as HTMLElement & {
      defaultColDef?: Record<string, unknown>;
      sizeColumnsToFit?: boolean;
    };
    expect(table.defaultColDef).toEqual(jasmine.objectContaining({ flex: 1, sortable: true, filter: true }));
    expect(table.sizeColumnsToFit).toBeTrue();
  });
});
