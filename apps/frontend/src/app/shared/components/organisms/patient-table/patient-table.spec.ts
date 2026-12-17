import { TestBed } from '@angular/core/testing';
import { PatientTableOrganism } from './patient-table';
import { Patient } from '../../../../models/patient.model';

describe('PatientTableOrganism', () => {
  let component: PatientTableOrganism;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PatientTableOrganism],
    })
      .overrideComponent(PatientTableOrganism, { set: { template: '' } })
      .compileComponents();

    const fixture = TestBed.createComponent(PatientTableOrganism);
    component = fixture.componentInstance;
  });

  const basePatient = (overrides: Partial<Patient> = {}): Patient =>
    ({
      id: '1',
      nombre: 'Ana García',
      email: 'ana@example.com',
      dado_de_baja: false,
      acceso_portal: true,
      created_at: '2026-01-01T00:00:00Z',
      ...overrides,
    }) as Patient;

  it('resolves effective menu URL prioritizing current_menus[0] over legacy menu_url', () => {
    const p = basePatient({
      menu_url: 'https://r2/old.pdf',
      current_menus: [{ name: 'Nuevo', url: 'https://r2/new.pdf', uploaded_at: new Date().toISOString() }],
    });
    expect(component.getEffectiveMenuUrl(p)).toBe('https://r2/new.pdf');

    const legacy = basePatient({ menu_url: 'https://r2/legacy.pdf', current_menus: [] });
    expect(component.getEffectiveMenuUrl(legacy)).toBe('https://r2/legacy.pdf');
    expect(component.getEffectiveMenuUrl(basePatient())).toBeNull();
  });

  it('classifies menu status as active, expired, or none based on plan_duration_days', () => {
    const now = Date.now();
    const recent = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
    const old = new Date(now - 20 * 24 * 60 * 60 * 1000).toISOString();

    expect(
      component.getMenuStatus(
        basePatient({ menu_url: 'https://r2/m.pdf', menu_created_at: recent, plan_duration_days: 7 }),
      ),
    ).toBe('active');

    expect(
      component.getMenuStatus(
        basePatient({ menu_url: 'https://r2/m.pdf', menu_created_at: old, plan_duration_days: 7 }),
      ),
    ).toBe('expired');

    expect(component.getMenuStatus(basePatient())).toBe('none');
  });

  it('computes appointment progress safely clamped to 0..100', () => {
    expect(component.getAppointmentProgress(basePatient({ plan_citas: 4, plan_citas_completadas: 3 }))).toBe(75);
    expect(component.getAppointmentProgress(basePatient({ plan_citas: 2, plan_citas_completadas: 5 }))).toBe(100);
    expect(component.getAppointmentProgress(basePatient({ plan_citas: null }))).toBe(0);
  });

  it('detects real allergies while ignoring "Ninguna" and "Sin alergias"', () => {
    expect(component.hasAllergies(basePatient({ alergias_alimentarias: 'Ninguna' }))).toBe(false);
    expect(component.hasAllergies(basePatient({ alergias_alimentarias: 'Sin alergias' }))).toBe(false);
    expect(component.hasAllergies(basePatient({ alergias_alimentarias: 'Camarón' }))).toBe(true);
  });
});
