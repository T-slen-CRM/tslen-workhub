import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslateModule } from '@ngx-translate/core';
import { ToastrService } from 'ngx-toastr';
import { AgentAccessCardComponent } from './agent-access-card.component';
import { ConfigurationService } from '../../../services/ConfigurationService';

describe('AgentAccessCardComponent', () => {
    let fixture: ComponentFixture<AgentAccessCardComponent>;
    let component: AgentAccessCardComponent;
    let httpMock: HttpTestingController;
    let toastr: jasmine.SpyObj<ToastrService>;
    const url = 'http://api.test/api/v1/company/1/agent-access';

    beforeEach(async () => {
        toastr = jasmine.createSpyObj('ToastrService', ['success', 'error']);
        await TestBed.configureTestingModule({
            imports: [AgentAccessCardComponent, HttpClientTestingModule, NoopAnimationsModule, TranslateModule.forRoot()],
            providers: [
                { provide: ConfigurationService, useValue: { getApiHost: () => 'http://api.test/api/v1' } },
                { provide: ToastrService, useValue: toastr },
            ],
        }).compileComponents();

        fixture = TestBed.createComponent(AgentAccessCardComponent);
        component = fixture.componentInstance;
        httpMock = TestBed.inject(HttpTestingController);
        fixture.componentRef.setInput('companyId', 1);
        fixture.componentRef.setInput('enabled', false);
        fixture.detectChanges();
    });

    afterEach(() => httpMock.verify());

    it('shows the Company\'s current state', () => {
        expect(component.on()).toBe(false);
        fixture.componentRef.setInput('enabled', true);
        fixture.detectChanges();
        expect(component.on()).toBe(true);
    });

    it('turning it on sends the new state for this Company', () => {
        component.toggle(true);

        const req = httpMock.expectOne(url);
        expect(req.request.method).toBe('PATCH');
        expect(req.request.body).toEqual({ enabled: true });
        req.flush({ agentAccess: true });

        expect(component.on()).toBe(true);
        expect(component.saving()).toBe(false);
        expect(toastr.success).toHaveBeenCalled();
    });

    it('goes back to the old state and reports an error when saving fails', () => {
        component.toggle(true);
        httpMock.expectOne(url).flush('nope', { status: 403, statusText: 'Forbidden' });

        expect(component.on()).toBe(false);
        expect(toastr.error).toHaveBeenCalled();
    });

    it('renders a Material slide toggle', () => {
        expect(fixture.nativeElement.querySelector('mat-slide-toggle')).toBeTruthy();
    });
});
