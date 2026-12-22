import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, RouterModule } from '@angular/router';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ClinicalAnalyticsPage } from './clinical-analytics';
import { PatientService } from '../../services/patient';
import { AuthService } from '../../services/auth.service';
import { ToastService } from '../../shared/services/toast.service';

describe('ClinicalAnalyticsPage - Consultation Stats from Measurements (Week / Month / Year)', () => {
  let component: ClinicalAnalyticsPage;
  let fixture: ComponentFixture<ClinicalAnalyticsPage>;
  let patientServiceMock: any;
  let authServiceMock: any;
  let toastServiceMock: any;
  let routerMock: any;

  const mockOverview = {
    summary: {
      totalPatients: 40,
      totalActive: 30,
      withPackageCount: 15,
      withGoalsCount: 20,
      withGoalsAnd2PlusCount: 10,
      achievedCount: 5,
      almostCount: 2,
      inProgressCount: 3,
      stalledCount: 0,
      noGoalCount: 10,
      successRatePct: 50,
      adherencePct: 75,
      measuredLast30DaysCount: 22,
      dataNeedsReviewCount: 0,
      totalWeightLostKg: 45,
      totalFatLostKg: 32,
      totalMuscleGainedKg: 12,
      avgVisceralFatDelta: -1,
      avgWaistDeltaCm: -4,
      packagesEndingSoonCount: 2,
      staleFollowupCount: 3,
      expiredMenusCount: 0,
      appointmentsThisWeekCount: 14,
    },
    consultationStats: {
      weekCount: 14,
      weekUniquePatientsCount: 11,
      weekLabel: '21–27 dic',
      monthCount: 58,
      monthUniquePatientsCount: 42,
      monthLabel: 'Diciembre 2026',
      yearCount: 612,
      yearUniquePatientsCount: 148,
      yearLabel: '2026',
      currentMonthKey: '2026-12',
      monthlyBreakdown: [
        { monthKey: '2026-01', monthIndex: 0, shortLabel: 'Ene', label: 'Enero 2026', count: 35, uniquePatientsCount: 28 },
        { monthKey: '2026-03', monthIndex: 2, shortLabel: 'Mar', label: 'Marzo 2026', count: 42, uniquePatientsCount: 31 },
        { monthKey: '2026-12', monthIndex: 11, shortLabel: 'Dic', label: 'Diciembre 2026', count: 58, uniquePatientsCount: 42 },
      ],
    },
    demographics: {
      totalPatients: 40,
      avgAge: 32,
      minAge: 18,
      maxAge: 60,
      patientTypes: [],
      planTypes: { withPackage: 15, singleVisit: 25 },
      genders: [],
      ageRanges: [],
    },
    byGoal: [],
    monthlyBreakdown: [],
    evolutionSeries: [],
    historicalResults: null,
    patients: [],
  };

  beforeEach(async () => {
    patientServiceMock = {
      getClinicalAnalyticsOverview: jest.fn().mockResolvedValue(mockOverview),
      getPatients: jest.fn().mockResolvedValue([]),
    };
    authServiceMock = {
      currentUser: jest.fn().mockReturnValue({ email: 'admin@nutrilev.com' }),
      isDevMode: jest.fn().mockReturnValue(false),
    };
    toastServiceMock = {
      show: jest.fn(),
    };
    routerMock = {
      navigate: jest.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [
        ClinicalAnalyticsPage,
        NoopAnimationsModule,
        HttpClientTestingModule,
        RouterModule.forRoot([]),
      ],
      providers: [
        { provide: PatientService, useValue: patientServiceMock },
        { provide: AuthService, useValue: authServiceMock },
        { provide: ToastService, useValue: toastServiceMock },
        { provide: Router, useValue: routerMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ClinicalAnalyticsPage);
    component = fixture.componentInstance;
  });

  it('renders weekly, monthly, and yearly consultations and distinct patients from overview', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    const statsSection = el.querySelector('[data-testid="consultations-stats"]');
    expect(statsSection).not.toBeNull();
    expect(statsSection?.textContent).toContain('14');
    expect(statsSection?.textContent).toContain('11 pacientes');
    expect(statsSection?.textContent).toContain('58');
    expect(statsSection?.textContent).toContain('42 pacientes diferentes');
    expect(statsSection?.textContent).toContain('612');
    expect(statsSection?.textContent).toContain('148 pacientes');
    expect(statsSection?.textContent).toContain('21–27 dic');
    expect(statsSection?.textContent).toContain('Diciembre 2026');
    expect(statsSection?.textContent).toContain('2026');
    expect(el.textContent).toContain('14 citas esta semana');
  });

  it('updates monthly consultations and distinct patients when selecting another month', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    const selectEl = el.querySelector('[data-testid="consultations-month-select"]') as HTMLSelectElement | null;
    expect(selectEl).not.toBeNull();

    component.selectConsultationMonth('2026-03');
    fixture.detectChanges();

    const monthCard = el.querySelector('[data-testid="consultations-month-card"]');
    expect(monthCard?.textContent).toContain('42');
    expect(monthCard?.textContent).toContain('31 pacientes diferentes');
    expect(monthCard?.textContent).toContain('Marzo 2026');
  });

  it('renders safely with zeros when consultationStats is absent in overview', async () => {
    patientServiceMock.getClinicalAnalyticsOverview.mockResolvedValue({
      ...mockOverview,
      consultationStats: undefined,
    });

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.loading()).toBe(false);
    const el: HTMLElement = fixture.nativeElement;
    const statsSection = el.querySelector('[data-testid="consultations-stats"]');
    expect(statsSection).not.toBeNull();
    expect(statsSection?.textContent).toContain('0');
  });
});
