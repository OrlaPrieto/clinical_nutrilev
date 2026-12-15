import { Component, OnInit, signal, computed, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { PatientService } from '../../services/patient';
import { ThemeService } from '../../shared/services/theme.service';
import { ToastService } from '../../shared/services/toast.service';
import { IconComponent } from '../../shared/components/atoms/icon/icon';
import { PatientDetailComponent } from '../../shared/components/organisms/patient-detail/patient-detail';
import { Patient } from '../../models/patient.model';

export type GoalStatusFilter = 'all' | 'achieved' | 'almost' | 'in_progress' | 'stalled' | 'no_goal' | 'ending_package' | 'stale_followup';

@Component({
  selector: 'app-clinical-analytics-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    IconComponent,
    PatientDetailComponent,
  ],
  templateUrl: './clinical-analytics.html',
  styleUrl: './clinical-analytics.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClinicalAnalyticsPage implements OnInit {
  private patientService = inject(PatientService);
  private router = inject(Router);
  private titleService = inject(Title);
  private toastService = inject(ToastService);
  public themeService = inject(ThemeService);
  protected readonly Math = Math;

  loading = signal<boolean>(true);
  overview = signal<any | null>(null);
  statusFilter = signal<GoalStatusFilter>('all');
  goalTypeFilter = signal<'all' | 'bajar_peso' | 'bajar_grasa' | 'subir_musculo'>('all');
  genderFilter = signal<'all' | 'femenino' | 'masculino' | 'otro'>('all');
  ageGroupFilter = signal<string>('all');
  searchTerm = signal<string>('');
  selectedMonthKey = signal<string>('latest');

  selectedPatient = signal<Patient | null>(null);
  displayDetail = signal<boolean>(false);

  summary = computed(() => this.overview()?.summary || {
    totalActive: 0,
    withGoalsCount: 0,
    achievedCount: 0,
    almostCount: 0,
    inProgressCount: 0,
    stalledCount: 0,
    noGoalCount: 0,
    successRatePct: 0,
    totalWeightLostKg: 0,
    totalFatLostKg: 0,
    totalMuscleGainedKg: 0,
    avgVisceralFatDelta: 0,
    avgWaistDeltaCm: 0,
    packagesEndingSoonCount: 0,
    staleFollowupCount: 0,
    expiredMenusCount: 0,
  });

  byGoal = computed(() => this.overview()?.byGoal || []);
  monthlyTrend = computed(() => this.overview()?.monthlyTrend || []);
  monthlyBreakdown = computed<any[]>(() => this.overview()?.monthlyBreakdown || []);
  globalRecords = computed(() => this.overview()?.globalRecords || {
    topWeightLoss: [],
    topFatLoss: [],
    topMuscleGain: [],
  });

  monthOptions = computed(() => [...this.monthlyBreakdown()].reverse());

  effectiveMonthKey = computed(() => {
    const sel = this.selectedMonthKey();
    const list = this.monthlyBreakdown();
    if (sel === 'all' || list.length === 0) return 'all';
    if (sel === 'latest') return list[list.length - 1].monthKey;
    return list.some((m) => m.monthKey === sel) ? sel : list[list.length - 1].monthKey;
  });

  selectedMonthIndex = computed(() => {
    const key = this.effectiveMonthKey();
    if (key === 'all') return -1;
    return this.monthlyBreakdown().findIndex((m) => m.monthKey === key);
  });

  selectedMonthStats = computed(() => {
    const idx = this.selectedMonthIndex();
    if (idx < 0) return null;
    return this.monthlyBreakdown()[idx] || null;
  });

  previousMonthStats = computed(() => {
    const idx = this.selectedMonthIndex();
    if (idx <= 0) return null;
    return this.monthlyBreakdown()[idx - 1] || null;
  });

  canGoPrevMonth = computed(() => this.selectedMonthIndex() > 0);
  canGoNextMonth = computed(() => {
    const idx = this.selectedMonthIndex();
    return idx >= 0 && idx < this.monthlyBreakdown().length - 1;
  });
  demographics = computed(() => this.overview()?.demographics || {
    totalPatients: 0,
    avgAge: null,
    minAge: null,
    maxAge: null,
    patientTypes: [],
    planTypes: { withPackage: 0, singleVisit: 0 },
    genders: [],
    ageRanges: [],
  });

  maxAgeRangeCount = computed(() => {
    const ranges = this.demographics().ageRanges || [];
    return Math.max(1, ...ranges.map((r: any) => r.count || 0));
  });

  genderDonutSegments = computed(() => {
    const d = this.demographics();
    const genders = d.genders || [];
    const total = d.totalPatients || 0;
    const circumference = 2 * Math.PI * 42; // r = 42 -> ~263.89
    if (total === 0) return [];
    let offset = 0;
    return genders.map((g: any) => {
      const dashLen = (g.count / total) * circumference;
      const seg = {
        ...g,
        dashArray: `${dashLen} ${circumference}`,
        dashOffset: -offset,
      };
      offset += dashLen;
      return seg;
    });
  });

  maxMonthlyKg = computed(() => {
    const items = this.monthlyTrend();
    const max = Math.max(1, ...items.map((m: any) => Math.max(m.weightLostKg || 0, m.muscleGainedKg || 0)));
    return max;
  });

  donutSegments = computed(() => {
    const s = this.summary();
    const total = s.totalActive || 0;
    const circumference = 2 * Math.PI * 52; // r = 52 -> ~326.725
    const defs = [
      { key: 'achieved' as GoalStatusFilter, label: 'Meta Lograda', count: s.achievedCount, color: '#10b981' },
      { key: 'almost' as GoalStatusFilter, label: 'Por Lograrla', count: s.almostCount, color: '#f59e0b' },
      { key: 'in_progress' as GoalStatusFilter, label: 'En Progreso', count: s.inProgressCount, color: '#8b5cf6' },
      { key: 'stalled' as GoalStatusFilter, label: 'Alerta / Estancado', count: s.stalledCount, color: '#f43f5e' },
      { key: 'no_goal' as GoalStatusFilter, label: 'Sin Meta', count: s.noGoalCount, color: '#94a3b8' },
    ];

    if (total === 0) return [];

    let offset = 0;
    return defs.map((d) => {
      const pct = (d.count / total) * 100;
      const dashLen = (d.count / total) * circumference;
      const seg = {
        ...d,
        pct: Math.round(pct),
        dashArray: `${dashLen} ${circumference}`,
        dashOffset: -offset,
      };
      offset += dashLen;
      return seg;
    });
  });

  filteredPatients = computed(() => {
    const rows: any[] = this.overview()?.patients || [];
    const status = this.statusFilter();
    const goal = this.goalTypeFilter();
    const gender = this.genderFilter();
    const ageGroup = this.ageGroupFilter();
    const term = this.searchTerm().trim().toLowerCase();

    return rows.filter((r) => {
      if (goal !== 'all' && r.goalType !== goal) return false;
      if (gender !== 'all' && r.gender !== gender) return false;
      if (ageGroup !== 'all' && r.ageGroup !== ageGroup) return false;
      if (status === 'ending_package' && !r.packageEndingSoon) return false;
      else if (status === 'stale_followup' && !(r.daysSinceLastProgress !== null && r.daysSinceLastProgress > 30)) return false;
      else if (status !== 'all' && status !== 'ending_package' && status !== 'stale_followup' && r.status !== status) return false;

      if (term) {
        return (r.nombre || '').toLowerCase().includes(term) || (r.email || '').toLowerCase().includes(term);
      }
      return true;
    });
  });

  ngOnInit() {
    this.titleService.setTitle('Progreso Global - Nutrilev');
    this.loadOverview();
  }

  async loadOverview() {
    this.loading.set(true);
    try {
      const data = await this.patientService.getClinicalAnalyticsOverview();
      this.overview.set(data);
    } catch (err) {
      console.error('Error loading clinical analytics:', err);
      this.toastService.show('No se pudo cargar el análisis global de pacientes.', 'error');
    } finally {
      this.loading.set(false);
    }
  }

  goBack() {
    this.router.navigate(['/dashboard']);
  }

  toggleStatusFilter(status: GoalStatusFilter) {
    this.statusFilter.set(this.statusFilter() === status ? 'all' : status);
  }

  toggleGenderFilter(gender: 'femenino' | 'masculino' | 'otro') {
    this.genderFilter.set(this.genderFilter() === gender ? 'all' : gender);
  }

  toggleAgeGroupFilter(ageGroup: string) {
    this.ageGroupFilter.set(this.ageGroupFilter() === ageGroup ? 'all' : ageGroup);
  }

  clearAllFilters() {
    this.statusFilter.set('all');
    this.goalTypeFilter.set('all');
    this.genderFilter.set('all');
    this.ageGroupFilter.set('all');
    this.searchTerm.set('');
  }

  selectMonth(monthKey: string) {
    this.selectedMonthKey.set(monthKey);
  }

  stepMonth(delta: -1 | 1) {
    const list = this.monthlyBreakdown();
    const idx = this.selectedMonthIndex();
    if (idx < 0) return;
    const nextIdx = idx + delta;
    if (nextIdx >= 0 && nextIdx < list.length) {
      this.selectedMonthKey.set(list[nextIdx].monthKey);
    }
  }

  formatDelta(curr: number, prev: number | null | undefined, unit = ''): string | null {
    if (prev === null || prev === undefined) return null;
    const diff = Number((curr - prev).toFixed(1));
    if (diff === 0) return `0${unit} vs mes ant.`;
    return `${diff > 0 ? '+' : ''}${diff}${unit} vs mes ant.`;
  }

  getSparklinePoints(values: number[]): string {
    if (!values || values.length < 2) return '';
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const width = 76;
    const height = 22;
    return values
      .map((val, idx) => {
        const x = (idx / (values.length - 1)) * width;
        const y = height - ((val - min) / range) * (height - 4) - 2;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }

  getGoalLabel(goalType: string | null): string {
    switch (goalType) {
      case 'bajar_peso': return 'Bajar Peso';
      case 'bajar_grasa': return 'Bajar Grasa';
      case 'subir_musculo': return 'Subir Músculo';
      default: return 'Sin definir';
    }
  }

  getStatusBadge(status: string): { label: string; classes: string } {
    switch (status) {
      case 'achieved':
        return { label: 'Lograda', classes: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' };
      case 'almost':
        return { label: 'Por Lograr', classes: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20' };
      case 'in_progress':
        return { label: 'En Progreso', classes: 'bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20' };
      case 'stalled':
        return { label: 'Alerta', classes: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20' };
      default:
        return { label: 'Sin Meta', classes: 'bg-slate-500/10 text-slate-500 dark:text-slate-400 border-slate-500/20' };
    }
  }

  async openPatientDetail(row: any) {
    try {
      const fullPatient = await this.patientService.getPatientByEmail(row.email);
      if (fullPatient) {
        this.selectedPatient.set(fullPatient);
        this.displayDetail.set(true);
      }
    } catch (err) {
      console.error('Error opening patient detail:', err);
      this.toastService.show('No se pudo abrir el expediente del paciente.', 'error');
    }
  }
}
