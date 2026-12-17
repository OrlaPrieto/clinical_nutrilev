import { TestBed } from '@angular/core/testing';
import { ComponentRef } from '@angular/core';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { PatientDetailComponent } from './patient-detail';
import { PatientService } from '../../../../services/patient';
import { AuthService } from '../../../../services/auth.service';
import { AnalyticsService } from '../../../../shared/services/analytics.service';
import { ToastService } from '../../../../shared/services/toast.service';

describe('PatientDetailComponent (Quick Consult Helpers)', () => {
  let component: PatientDetailComponent;
  let componentRef: ComponentRef<PatientDetailComponent>;

  const mockPatientService = {
    getPatientProgress: jest.fn().mockResolvedValue([]),
    addPatientEntry: jest.fn().mockResolvedValue({}),
  };

  const mockAuthService = {
    currentUser: jest.fn().mockReturnValue({ email: 'admin@nutrilev.com' }),
    userRole: jest.fn().mockReturnValue('admin'),
  };

  const mockAnalytics = { logEvent: jest.fn() };
  const mockToast = { show: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();

    await TestBed.configureTestingModule({
      imports: [PatientDetailComponent, HttpClientTestingModule],
      providers: [
        { provide: PatientService, useValue: mockPatientService },
        { provide: AuthService, useValue: mockAuthService },
        { provide: AnalyticsService, useValue: mockAnalytics },
        { provide: ToastService, useValue: mockToast },
      ],
    })
      .overrideComponent(PatientDetailComponent, {
        set: { template: '' },
      })
      .compileComponents();

    const fixture = TestBed.createComponent(PatientDetailComponent);
    component = fixture.componentInstance;
    componentRef = fixture.componentRef;
  });

  it('formats height unit automatically: meters (< 3) vs centimeters (>= 3)', () => {
    componentRef.setInput('patient', { id: '1', nombre: 'Ana', email: 'a@b.com', estatura: '1.69' });
    expect(component.heightUnit()).toBe('m');
    expect(component.formattedHeight()).toBe('1.69 m');

    componentRef.setInput('patient', { id: '1', nombre: 'Ana', email: 'a@b.com', estatura: '169' });
    expect(component.heightUnit()).toBe('cm');
    expect(component.formattedHeight()).toBe('169 cm');

    componentRef.setInput('patient', { id: '1', nombre: 'Ana', email: 'a@b.com', estatura: '1.72 m' });
    expect(component.heightUnit()).toBe('');
    expect(component.formattedHeight()).toBe('1.72 m');
  });

  it('builds normalized WhatsApp URLs for 10-digit Mexican phones and ignores invalid phones', () => {
    componentRef.setInput('patient', { id: '1', nombre: 'Ana', email: 'a@b.com', telefono: '(614) 123-4567' });
    expect(component.whatsappUrl()).toBe('https://wa.me/526141234567');

    componentRef.setInput('patient', { id: '1', nombre: 'Ana', email: 'a@b.com', telefono: '123' });
    expect(component.whatsappUrl()).toBeNull();
  });

  it('detects meaningful allergies while ignoring "Ninguna" or "No"', () => {
    componentRef.setInput('patient', { id: '1', nombre: 'Ana', email: 'a@b.com', alergias_alimentarias: 'Ninguna' });
    expect(component.hasPatientAllergies()).toBe(false);

    componentRef.setInput('patient', { id: '1', nombre: 'Ana', email: 'a@b.com', alergias_alimentarias: 'Nueces y mariscos' });
    expect(component.hasPatientAllergies()).toBe(true);
  });

  it('parses structured JSON clinical notes sorted newest first', () => {
    const notesJson = JSON.stringify([
      { id: 'n1', text: 'Primera nota', category: 'general', created_at: '2026-10-01T10:00:00Z' },
      { id: 'n2', text: 'Nota más reciente', category: 'dieta', created_at: '2026-12-01T10:00:00Z' },
    ]);
    componentRef.setInput('patient', { id: '1', nombre: 'Ana', email: 'a@b.com', notas: notesJson });
    TestBed.flushEffects();

    const parsed = component.parsedNotesList();
    expect(parsed).toHaveLength(2);
    expect(parsed[0].text).toBe('Nota más reciente');
  });
});
