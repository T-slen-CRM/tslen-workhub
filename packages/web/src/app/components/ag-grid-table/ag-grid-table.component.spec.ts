import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { AgGridTableComponent } from './ag-grid-table.component';
import { APP_GRID_THEME, APP_GRID_THEME_PARAMS } from './app-grid-theme';

describe('AgGridTableComponent', () => {
  function build (sizeColumnsToFit: boolean) {
    TestBed.configureTestingModule({
      declarations: [AgGridTableComponent],
      schemas: [NO_ERRORS_SCHEMA],
    });
    const fixture = TestBed.createComponent(AgGridTableComponent);
    fixture.componentRef.setInput('sizeColumnsToFit', sizeColumnsToFit);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  it("re-fits columns whenever the grid reports its own size changed, not just once at init - a column layout computed against the container's transient (e.g. mid-transition) width never gets corrected otherwise", () => {
    const component = build(true);
    const sizeColumnsToFitSpy = jest.fn();
    (component as unknown as { agGrid: unknown }).agGrid = { api: { sizeColumnsToFit: sizeColumnsToFitSpy } };

    component.onGridSizeChanged();

    expect(sizeColumnsToFitSpy).toHaveBeenCalled();
  });

  it('does not force-fit columns on a size change when sizeColumnsToFit is off', () => {
    const component = build(false);
    const sizeColumnsToFitSpy = jest.fn();
    (component as unknown as { agGrid: unknown }).agGrid = { api: { sizeColumnsToFit: sizeColumnsToFitSpy } };

    component.onGridSizeChanged();

    expect(sizeColumnsToFitSpy).not.toHaveBeenCalled();
  });

  describe('rowHeight/headerHeight inputs', () => {
    // The template hardcoded [rowHeight]="38" and [headerHeight]="81"
    // instead of binding to these signal inputs, so every consumer passing
    // a custom value (audit-log/inventory pass rowHeight=43/headerHeight=50)
    // had it silently ignored.
    it('passes a custom rowHeight through to the underlying grid', () => {
      TestBed.configureTestingModule({
        declarations: [AgGridTableComponent],
        schemas: [NO_ERRORS_SCHEMA],
      });
      const fixture = TestBed.createComponent(AgGridTableComponent);
      fixture.componentRef.setInput('rowHeight', 43);
      fixture.detectChanges();

      const grid = fixture.debugElement.query(By.css('ag-grid-angular'));

      expect((grid.nativeElement as { rowHeight?: number }).rowHeight).toBe(43);
    });

    it('passes a custom headerHeight through to the underlying grid', () => {
      TestBed.configureTestingModule({
        declarations: [AgGridTableComponent],
        schemas: [NO_ERRORS_SCHEMA],
      });
      const fixture = TestBed.createComponent(AgGridTableComponent);
      fixture.componentRef.setInput('headerHeight', 50);
      fixture.detectChanges();

      const grid = fixture.debugElement.query(By.css('ag-grid-angular'));

      expect((grid.nativeElement as { headerHeight?: number }).headerHeight).toBe(50);
    });
  });

  // A one-row table (Google permissions) inherited the page-height wrapper
  // and rendered a screen of empty grid under its single row.
  describe('autoHeight input', () => {
    function build(autoHeight?: boolean) {
      TestBed.configureTestingModule({ declarations: [AgGridTableComponent], schemas: [NO_ERRORS_SCHEMA] });
      const fixture = TestBed.createComponent(AgGridTableComponent);
      if (autoHeight !== undefined) fixture.componentRef.setInput('autoHeight', autoHeight);
      fixture.detectChanges();
      return fixture;
    }

    it('sizes the grid to its rows when set', () => {
      const fixture = build(true);
      const grid = fixture.debugElement.query(By.css('ag-grid-angular')).nativeElement as { domLayout?: string };
      const wrapper = fixture.debugElement.query(By.css('div')).nativeElement as HTMLElement;

      expect(grid.domLayout).toBe('autoHeight');
      expect(wrapper.classList).not.toContain('ag-grid-full-height');
    });

    it('keeps the full-height layout by default', () => {
      const fixture = build();
      const grid = fixture.debugElement.query(By.css('ag-grid-angular')).nativeElement as { domLayout?: string };
      const wrapper = fixture.debugElement.query(By.css('div')).nativeElement as HTMLElement;

      expect(grid.domLayout).toBe('normal');
      expect(wrapper.classList).toContain('ag-grid-full-height');
    });
  });

  describe('defaultColDef input', () => {
    function grid(set?: Record<string, unknown>) {
      TestBed.configureTestingModule({ declarations: [AgGridTableComponent], schemas: [NO_ERRORS_SCHEMA] });
      const fixture = TestBed.createComponent(AgGridTableComponent);
      if (set) fixture.componentRef.setInput('defaultColDef', set);
      fixture.detectChanges();
      return fixture.debugElement.query(By.css('ag-grid-angular')).nativeElement as { defaultColDef?: unknown };
    }

    it('keeps the old resizable/75px default when none is given', () => {
      expect(grid().defaultColDef).toEqual({ resizable: true, width: 75 });
    });

    it('passes a consumer-supplied default column definition through', () => {
      const custom = { flex: 1, sortable: true, filter: true, minWidth: 200 };
      expect(grid(custom).defaultColDef).toEqual(custom);
    });
  });

  describe('theming (ADR 0003)', () => {
    function gridEl() {
      TestBed.configureTestingModule({ declarations: [AgGridTableComponent], schemas: [NO_ERRORS_SCHEMA] });
      const fixture = TestBed.createComponent(AgGridTableComponent);
      fixture.detectChanges();
      return fixture.debugElement.query(By.css('ag-grid-angular')).nativeElement as HTMLElement & { theme?: unknown };
    }

    it('gives the grid the shared Theming API theme built from the Material tokens', () => {
      expect(gridEl().theme).toBe(APP_GRID_THEME);
    });

    it('no longer applies the legacy ag-theme-material CSS class, which would fight the theme', () => {
      expect(gridEl().classList).not.toContain('ag-theme-material');
    });

    it('the shared theme reads its colours and font from the Material tokens', () => {
      const params = APP_GRID_THEME_PARAMS;
      expect(params.backgroundColor).toBe('var(--mat-sys-surface)');
      expect(params.foregroundColor).toBe('var(--mat-sys-on-surface)');
      expect(params.accentColor).toBe('var(--mat-sys-primary)');
      expect(params.fontFamily).toBe('inherit');
    });

    // Quartz defaults to color-scheme: light on the grid, which pins every
    // light-dark() token to its light value, so dark mode rendered a light grid.
    it("inherits the page's colour scheme so the tokens resolve for dark mode too", () => {
      expect(APP_GRID_THEME_PARAMS.browserColorScheme).toBe('inherit');
    });
  });
});
