import { Component, OnInit, signal, computed, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { PatientService } from '../../services/patient';
import { AppointmentService, AppointmentStats } from '../../services/appointment.service';
import { AuthService } from '../../services/auth.service';
import { ThemeService } from '../../shared/services/theme.service';
import { ToastService } from '../../shared/services/toast.service';
import { IconComponent } from '../../shared/components/atoms/icon/icon';
import { PatientDetailComponent } from '../../shared/components/organisms/patient-detail/patient-detail';
import { Patient } from '../../models/patient.model';
import { cleanMetricNumber } from '@shared/index';
import {
  SocialShareCardModalComponent,
  ShareModalData,
  PodiumMetricKey,
} from './components/social-share-card-modal/social-share-card-modal';

export type AnalyticsTab = 'gestion' | 'resultados';
export type PatientTableFilter =
  | 'all'
  | 'attention'
  | 'review'
  | 'achieved'
  | 'no_goal'
  | 'ending_package'
  | 'stale_followup';
export type PatientSortColumn = 'priority' | 'nombre' | 'goalType' | 'progressPct' | 'status';
export type EvolutionMetric = 'weight' | 'fat' | 'muscle' | 'waist';
export type EvolutionPeriod = '3m' | '6m' | '1y' | 'all';
export type ResultsPeriodMode = 'month' | 'historical';

interface OutlierApprovalRecord {
  approvedBy: string;
  approvedAt: string;
}

const OUTLIER_APPROVALS_KEY = 'nutrilev-outlier-approvals-v1';

@Component({
  selector: 'app-clinical-analytics-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    IconComponent,
    PatientDetailComponent,
    SocialShareCardModalComponent,
  ],
  templateUrl: './clinical-analytics.html',
  styleUrl: './clinical-analytics.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClinicalAnalyticsPage implements OnInit {
  private patientService = inject(PatientService);
  private appointmentService = inject(AppointmentService);
  private authService = inject(AuthService);
  private router = inject(Router);
  private titleService = inject(Title);
  private toastService = inject(ToastService);
  public themeService = inject(ThemeService);

  // Global view state
  loading = signal<boolean>(true);
  periodSwitching = signal<boolean>(false);
  activeView = signal<AnalyticsTab>('gestion');
  overview = signal<any | null>(null);
  appointmentStats = signal<AppointmentStats | null>(null);
  appointmentStatsLoading = signal<boolean>(true);
  selectedConsultationMonthKey = signal<string>('');

  // Phase 3 (Management) state
  tableFilter = signal<PatientTableFilter>('all');
  searchTerm = signal<string>('');
  sortColumn = signal<PatientSortColumn>('priority');
  sortDirection = signal<'asc' | 'desc'>('asc');
  currentPage = signal<number>(1);
  pageSize = signal<number>(10);
  evolutionMetric = signal<EvolutionMetric>('weight');
  evolutionPeriod = signal<EvolutionPeriod>('6m');
  portfolioAccordionOpen = signal<boolean>(false);

  // Phase 2 (Resultados) state — Podium defaults to 'fat' (Rule 2.1)
  resultsPeriodMode = signal<ResultsPeriodMode>('month');
  selectedMonthKey = signal<string>('latest');
  podiumMetric = signal<PodiumMetricKey>('fat');
  approvedOutliers = signal<Record<string, OutlierApprovalRecord>>(this.loadOutlierApprovals());

  // Modals
  selectedPatient = signal<Patient | null>(null);
  displayDetail = signal<boolean>(false);
  shareModalOpen = signal<boolean>(false);
  shareModalData = signal<ShareModalData | null>(null);

  // Derived data
  summary = computed(() => this.overview()?.summary || {
    totalPatients: 0,
    totalActive: 0,
    withPackageCount: 0,
    withGoalsCount: 0,
    withGoalsAnd2PlusCount: 0,
    achievedCount: 0,
    almostCount: 0,
    inProgressCount: 0,
    stalledCount: 0,
    noGoalCount: 0,
    successRatePct: 0,
    adherencePct: 0,
    measuredLast30DaysCount: 0,
    dataNeedsReviewCount: 0,
    totalWeightLostKg: 0,
    totalFatLostKg: 0,
    totalMuscleGainedKg: 0,
    avgVisceralFatDelta: 0,
    avgWaistDeltaCm: 0,
    packagesEndingSoonCount: 0,
    staleFollowupCount: 0,
    expiredMenusCount: 0,
    appointmentsThisWeekCount: 0,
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

  byGoal = computed(() => this.overview()?.byGoal || []);
  monthlyBreakdown = computed<any[]>(() => this.overview()?.monthlyBreakdown || []);
  evolutionSeries = computed<any[]>(() => this.overview()?.evolutionSeries || []);
  historicalResults = computed(() => this.overview()?.historicalResults || null);

  currentMonthStats = computed(() => {
    const list = this.monthlyBreakdown();
    return list.length > 0 ? list[list.length - 1] : null;
  });

  previousMonthStats = computed(() => {
    const list = this.monthlyBreakdown();
    return list.length > 1 ? list[list.length - 2] : null;
  });

  appointmentsThisWeekCount = computed(() => {
    const stats = this.appointmentStats();
    if (stats && stats.source === 'google_calendar') {
      return stats.weekCount;
    }
    return this.summary().appointmentsThisWeekCount || 0;
  });

  consultationMonthOptions = computed(() => this.appointmentStats()?.monthlyBreakdown || []);

  effectiveConsultationMonthKey = computed(() => {
    const selected = this.selectedConsultationMonthKey();
    const options = this.consultationMonthOptions();
    if (selected && options.some((m) => m.monthKey === selected)) {
      return selected;
    }
    const currentKey = this.appointmentStats()?.currentMonthKey;
    if (currentKey && options.some((m) => m.monthKey === currentKey)) {
      return currentKey;
    }
    return options.length > 0 ? options[options.length - 1].monthKey : '';
  });

  selectedConsultationMonth = computed(() => {
    const stats = this.appointmentStats();
    const options = this.consultationMonthOptions();
    const key = this.effectiveConsultationMonthKey();
    const found = options.find((m) => m.monthKey === key);
    if (found) {
      return {
        count: found.count,
        label: found.label,
        isCurrentMonth: !stats?.currentMonthKey || found.monthKey === stats.currentMonthKey,
      };
    }
    return {
      count: stats?.monthCount ?? 0,
      label: stats?.monthLabel || 'Mes actual',
      isCurrentMonth: true,
    };
  });

  hasAnyActionItems = computed(() => {
    const s = this.summary();
    return (
      (s.packagesEndingSoonCount || 0) > 0 ||
      (s.staleFollowupCount || 0) > 0 ||
      (s.dataNeedsReviewCount || 0) > 0 ||
      this.appointmentsThisWeekCount() > 0
    );
  });

  // Rule 3.1: Priority sort rank (1..7)
  private getPriorityRank(row: any): number {
    if (row.dataNeedsReview) return 1;
    if (row.daysSinceLastProgress !== null && row.daysSinceLastProgress > 30) return 2;
    if (row.packageEndingSoon) return 3;
    if (row.status === 'stalled' || row.status === 'no_progress' || row.status === 'already_met_at_start') return 4;
    if (row.status === 'in_progress' || row.status === 'almost') return 5;
    if (row.status === 'achieved') return 6;
    return 7; // no_goal
  }

  filteredPatients = computed(() => {
    const rows: any[] = this.overview()?.patients || [];
    const filter = this.tableFilter();
    const term = this.searchTerm().trim().toLowerCase();
    const col = this.sortColumn();
    const dir = this.sortDirection() === 'asc' ? 1 : -1;

    const filtered = rows.filter((r) => {
      if (filter === 'review') {
        if (!r.dataNeedsReview) return false;
      } else if (filter === 'attention') {
        const needsAttention =
          r.dataNeedsReview ||
          r.status === 'stalled' ||
          r.status === 'no_progress' ||
          r.status === 'already_met_at_start' ||
          r.packageEndingSoon ||
          (r.daysSinceLastProgress !== null && r.daysSinceLastProgress > 30);
        if (!needsAttention) return false;
      } else if (filter === 'achieved' && r.status !== 'achieved') {
        return false;
      } else if (filter === 'no_goal' && r.status !== 'no_goal') {
        return false;
      } else if (filter === 'ending_package' && !r.packageEndingSoon) {
        return false;
      } else if (filter === 'stale_followup' && !(r.daysSinceLastProgress !== null && r.daysSinceLastProgress > 30)) {
        return false;
      }

      if (term && !`${r.nombre} ${r.email}`.toLowerCase().includes(term)) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (col === 'priority') {
        const ra = this.getPriorityRank(a);
        const rb = this.getPriorityRank(b);
        if (ra !== rb) return ra - rb;
        // Tie-breakers per spec:
        // 2) Stale >30d: most days first
        if (ra === 2) return (b.daysSinceLastProgress ?? 0) - (a.daysSinceLastProgress ?? 0);
        // 3) Package ending soon: fewest remaining appointments first
        if (ra === 3) {
          const remA = (a.planCitas || 0) - (a.planCitasCompletadas || 0);
          const remB = (b.planCitas || 0) - (b.planCitasCompletadas || 0);
          return remA - remB;
        }
        return (a.nombre || '').localeCompare(b.nombre || '', 'es');
      }
      if (col === 'nombre') {
        return (a.nombre || '').localeCompare(b.nombre || '', 'es') * dir;
      }
      if (col === 'goalType') {
        return this.getGoalLabel(a.goalType).localeCompare(this.getGoalLabel(b.goalType), 'es') * dir;
      }
      if (col === 'progressPct') {
        return ((a.progressPct || 0) - (b.progressPct || 0)) * dir;
      }
      if (col === 'status') {
        return this.getStatusLabel(a).localeCompare(this.getStatusLabel(b), 'es') * dir;
      }
      return 0;
    });
  });

  totalFilteredCount = computed(() => this.filteredPatients().length);
  totalPages = computed(() => Math.max(1, Math.ceil(this.totalFilteredCount() / this.pageSize())));
  safeCurrentPage = computed(() => Math.min(Math.max(1, this.currentPage()), this.totalPages()));

  paginatedPatients = computed(() => {
    const p = this.safeCurrentPage();
    const sz = this.pageSize();
    return this.filteredPatients().slice((p - 1) * sz, p * sz);
  });

  paginationRangeLabel = computed(() => {
    const total = this.totalFilteredCount();
    if (total === 0) return '0 resultados';
    const start = (this.safeCurrentPage() - 1) * this.pageSize() + 1;
    const end = Math.min(total, this.safeCurrentPage() * this.pageSize());
    return `Mostrando ${start}–${end} de ${total}`;
  });

  // Monthly clinical totals across all validated patients (kg lost / gained / cm reduced per month)
  lineChartData = computed(() => {
    const rawSeries = this.evolutionSeries();
    const rawMonthly = this.monthlyBreakdown();
    const source = rawSeries.length > 0 ? rawSeries : rawMonthly;
    const period = this.evolutionPeriod();
    const metric = this.evolutionMetric();

    const sliceCount = period === '3m' ? 3 : period === '6m' ? 6 : period === '1y' ? 12 : source.length;

    const fieldMap: Record<EvolutionMetric, {
      valKey: string;
      nKey: string;
      unit: string;
      sign: string;
      title: string;
      summaryPrefix: string;
      noun: string;
    }> = {
      weight: {
        valKey: 'weightLostKg',
        nKey: 'nWeight',
        unit: 'kg',
        sign: '−',
        title: 'Total de peso perdido por mes',
        summaryPrefix: 'Total perdido',
        noun: 'de peso',
      },
      fat: {
        valKey: 'fatLostKg',
        nKey: 'nFat',
        unit: 'kg',
        sign: '−',
        title: 'Total de grasa perdida por mes',
        summaryPrefix: 'Total perdido',
        noun: 'de grasa',
      },
      muscle: {
        valKey: 'muscleGainedKg',
        nKey: 'nMuscle',
        unit: 'kg',
        sign: '+',
        title: 'Total de músculo ganado por mes',
        summaryPrefix: 'Total ganado',
        noun: 'de músculo',
      },
      waist: {
        valKey: 'waistLostCm',
        nKey: 'nWaist',
        unit: 'cm',
        sign: '−',
        title: 'Total de cintura reducida por mes',
        summaryPrefix: 'Total reducido',
        noun: 'de cintura',
      },
    };

    const meta = fieldMap[metric];

    const validPoints = source
      .slice(-sliceCount)
      .filter((item) => (item.measurementsCount || item.checkinsCount || 0) > 0 || (item[meta.valKey] || 0) > 0)
      .map((item) => ({
        monthKey: item.monthKey,
        label: item.label,
        fullLabel: item.fullLabel,
        value: this.cleanZero(Number(item[meta.valKey] || 0)),
        n: Number(item[meta.nKey] || item.uniquePatientsSeen || item.measurementsCount || item.checkinsCount || 0),
      }));

    if (validPoints.length < 3) {
      return {
        hasEnoughPoints: false,
        points: validPoints,
        polyline: '',
        coords: [] as Array<{ x: number; y: number; label: string; value: number; formatted: string; n: number }>,
        minVal: 0,
        maxVal: 0,
        unit: meta.unit,
        metricTitle: meta.title,
        summaryText: '',
        sampleN: 0,
        trendTone: 'neutral' as 'positive' | 'attention' | 'neutral',
        strokeColor: 'var(--brand)',
      };
    }

    const firstPt = validPoints[0];
    const lastPt = validPoints[validPoints.length - 1];
    const totalSum = this.cleanZero(validPoints.reduce((acc, p) => acc + p.value, 0));
    const maxN = Math.max(...validPoints.map((p) => p.n));

    const trendTone: 'positive' | 'attention' | 'neutral' = totalSum > 0 ? 'positive' : 'neutral';
    const summaryText = totalSum > 0
      ? `${meta.summaryPrefix}: ${meta.sign}${totalSum} ${meta.unit} ${meta.noun} (${firstPt.label} → ${lastPt.label})`
      : `Sin cambios registrados en el periodo (${firstPt.label} → ${lastPt.label})`;

    const strokeColor = totalSum > 0 ? 'var(--positive)' : 'var(--brand)';

    const vals = validPoints.map((p) => p.value);
    const rawMin = 0;
    const rawMax = Math.max(1, ...vals);
    const maxVal = this.cleanZero(rawMax * 1.18);
    const range = maxVal - rawMin || 1;

    const svgW = 640;
    const svgH = 200;
    const padX = 56;
    const padY = 24;
    const plotW = svgW - padX * 2;
    const plotH = svgH - padY * 2;

    const coords = validPoints.map((pt, i) => {
      const x = padX + (i / Math.max(1, validPoints.length - 1)) * plotW;
      const y = padY + plotH - ((pt.value - rawMin) / range) * plotH;
      const formatted = pt.value > 0 ? `${meta.sign}${pt.value} ${meta.unit}` : `0 ${meta.unit}`;
      return {
        x: Number(x.toFixed(1)),
        y: Number(y.toFixed(1)),
        label: pt.label,
        value: pt.value,
        formatted,
        n: pt.n,
      };
    });

    const polyline = coords.map((c) => `${c.x},${c.y}`).join(' ');
    return {
      hasEnoughPoints: true,
      points: validPoints,
      polyline,
      coords,
      minVal: 0,
      maxVal: this.cleanZero(rawMax),
      unit: meta.unit,
      metricTitle: meta.title,
      summaryText,
      sampleN: maxN,
      trendTone,
      strokeColor,
    };
  });

  // Gender Donut (fixed viewBox 0 0 120 120, r = 42, stroke = 14)
  genderDonutSegments = computed(() => {
    const genders = this.demographics().genders || [];
    const total = genders.reduce((sum: number, g: any) => sum + (g.count || 0), 0);
    if (total === 0) return [];
    const circumference = 2 * Math.PI * 42;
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

  maxAgeRangeCount = computed(() => {
    const ranges = this.demographics().ageRanges || [];
    return Math.max(1, ...ranges.map((r: any) => r.count || 0));
  });

  // Phase 2 (Resultados) selectors & computed payloads
  monthOptions = computed(() => [...this.monthlyBreakdown()].reverse());

  effectiveMonthKey = computed(() => {
    const sel = this.selectedMonthKey();
    const list = this.monthlyBreakdown();
    if (list.length === 0) return '';
    if (sel === 'latest') return list[list.length - 1].monthKey;
    return list.some((m) => m.monthKey === sel) ? sel : list[list.length - 1].monthKey;
  });

  selectedResultsMonth = computed(() => {
    const key = this.effectiveMonthKey();
    return this.monthlyBreakdown().find((m) => m.monthKey === key) || null;
  });

  activeResultsScope = computed(() => {
    const isHist = this.resultsPeriodMode() === 'historical';
    if (isHist) {
      const hr = this.historicalResults();
      return {
        isHistorical: true,
        scopeKey: 'historical',
        periodLabel: 'HISTÓRICO',
        periodPreposition: 'En Nutrilev',
        fatLostKg: this.cleanZero(hr?.fatLostKg || 0),
        muscleGainedKg: this.cleanZero(hr?.muscleGainedKg || 0),
        weightLostKg: this.cleanZero(hr?.weightLostKg || 0),
        podiums: hr?.podiums || { fat: null, weight: null, muscle: null },
        featuredCandidates: hr?.featuredTransformationCandidates || [],
        achievedInPeriodCount: hr?.milestones?.achievedCount ?? 0,
        milestones: hr?.milestones || { achievedCount: 0, withGoalsCount: 0, bestMeasurementStreak: null },
      };
    }

    const m = this.selectedResultsMonth();
    const monthName = m?.fullLabel ? m.fullLabel.split(' ')[0].toLowerCase() : 'este mes';
    return {
      isHistorical: false,
      scopeKey: m?.monthKey || 'month',
      periodLabel: (m?.fullLabel || 'ESTE MES').toUpperCase(),
      periodPreposition: `En ${monthName}`,
      fatLostKg: this.cleanZero(m?.fatLostKg || 0),
      muscleGainedKg: this.cleanZero(m?.muscleGainedKg || 0),
      weightLostKg: this.cleanZero(m?.weightLostKg || 0),
      podiums: m?.podiums || { fat: null, weight: null, muscle: null },
      featuredCandidates: m?.featuredTransformationCandidates || [],
      achievedInPeriodCount: m?.achievedInMonthCount ?? 0,
      milestones: this.historicalResults()?.milestones || { achievedCount: 0, withGoalsCount: 0, bestMeasurementStreak: null },
    };
  });

  /** Active podium with approved outliers merged in (Rule 1.3). */
  activePodiumResolved = computed(() => {
    const scope = this.activeResultsScope();
    const metric = this.podiumMetric();
    const rawPayload = scope.podiums?.[metric] || { allEligibleCount: 0, entries: [], outliersForReview: [] };
    const approvals = this.approvedOutliers();

    const rawOutliers: any[] = rawPayload.outliersForReview || [];
    const approvedFromQueue: any[] = [];
    const pendingOutliers: any[] = [];

    for (const o of rawOutliers) {
      const key = `${scope.scopeKey}:${metric}:${o.id}`;
      if (approvals[key]) {
        approvedFromQueue.push(o);
      } else {
        pendingOutliers.push(o);
      }
    }

    const merged = [...(rawPayload.entries || []), ...approvedFromQueue].sort(
      (a, b) => b.relativePct - a.relativePct,
    );

    return {
      entries: merged,
      pendingOutliers,
      allEligibleCount: merged.length,
    };
  });

  // Top 3 ordered 2 - 1 - 3 for display in Resultados
  activePodiumDisplaySlots = computed(() => {
    const entries: any[] = this.activePodiumResolved().entries || [];
    if (entries.length < 3) return [];
    return [
      { rank: 2, entry: entries[1] },
      { rank: 1, entry: entries[0] },
      { rank: 3, entry: entries[2] },
    ];
  });

  // Rule 2.4: Featured Transformation NEVER repeats the #1 of the active podium
  featuredTransformationResolved = computed(() => {
    const candidates: any[] = this.activeResultsScope().featuredCandidates || [];
    if (candidates.length === 0) return null;
    const top1Id = this.activePodiumResolved().entries?.[0]?.id || null;
    const nonRepeating = candidates.find((c) => c.id !== top1Id);
    return nonRepeating || null;
  });

  ngOnInit() {
    this.titleService.setTitle('Progreso Global Clínico · Nutrilev');
    this.loadOverview();
  }

  async loadOverview() {
    this.loading.set(true);
    this.appointmentStatsLoading.set(true);

    const [overviewResult, statsResult] = await Promise.allSettled([
      this.patientService.getClinicalAnalyticsOverview(),
      this.appointmentService.getAppointmentStats(),
    ]);

    if (overviewResult.status === 'fulfilled') {
      this.overview.set(overviewResult.value);
    } else {
      console.error('Error loading clinical analytics:', overviewResult.reason);
      this.toastService.show('No se pudo cargar el progreso clínico', 'error');
    }

    if (statsResult.status === 'fulfilled') {
      this.appointmentStats.set(statsResult.value);
    } else {
      console.warn('Unable to load appointment stats:', statsResult.reason);
      this.appointmentStats.set({
        weekCount: 0,
        monthCount: 0,
        yearCount: 0,
        weekLabel: 'Semana actual',
        monthLabel: 'Mes actual',
        yearLabel: `${new Date().getFullYear()}`,
        source: 'unavailable',
      });
    }

    this.appointmentStatsLoading.set(false);
    this.loading.set(false);
  }

  selectConsultationMonth(monthKey: string) {
    this.selectedConsultationMonthKey.set(monthKey);
  }

  setView(view: AnalyticsTab) {
    this.activeView.set(view);
  }

  setEvolutionPeriod(period: EvolutionPeriod) {
    if (this.evolutionPeriod() === period) return;
    this.triggerPeriodSkeleton(() => this.evolutionPeriod.set(period));
  }

  setResultsPeriodMode(mode: ResultsPeriodMode) {
    if (this.resultsPeriodMode() === mode) return;
    this.triggerPeriodSkeleton(() => this.resultsPeriodMode.set(mode));
  }

  selectResultsMonth(key: string) {
    this.triggerPeriodSkeleton(() => this.selectedMonthKey.set(key));
  }

  private triggerPeriodSkeleton(fn: () => void) {
    this.periodSwitching.set(true);
    fn();
    setTimeout(() => this.periodSwitching.set(false), 180);
  }

  applyActionFilter(filter: PatientTableFilter) {
    this.tableFilter.set(this.tableFilter() === filter ? 'all' : filter);
    this.currentPage.set(1);
    const tableEl = document.getElementById('patients-table-section');
    tableEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  setTableFilter(filter: PatientTableFilter) {
    this.tableFilter.set(filter);
    this.currentPage.set(1);
  }

  onSearchChange(term: string) {
    this.searchTerm.set(term);
    this.currentPage.set(1);
  }

  toggleSort(column: PatientSortColumn) {
    if (this.sortColumn() === column) {
      this.sortDirection.set(this.sortDirection() === 'asc' ? 'desc' : 'asc');
    } else {
      this.sortColumn.set(column);
      this.sortDirection.set(column === 'progressPct' ? 'desc' : 'asc');
    }
    this.currentPage.set(1);
  }

  resetSort() {
    this.sortColumn.set('priority');
    this.sortDirection.set('asc');
    this.currentPage.set(1);
  }

  setPageSize(size: number) {
    this.pageSize.set(Number(size) || 10);
    this.currentPage.set(1);
  }

  goToPage(page: number) {
    const clamped = Math.max(1, Math.min(this.totalPages(), page));
    this.currentPage.set(clamped);
  }

  approveOutlierForPublish(candidate: any) {
    const scope = this.activeResultsScope();
    const metric = this.podiumMetric();
    const key = `${scope.scopeKey}:${metric}:${candidate.id}`;
    const record: OutlierApprovalRecord = {
      approvedBy: this.authService.currentUser()?.email || 'nutriologo',
      approvedAt: new Date().toISOString(),
    };
    const updated = { ...this.approvedOutliers(), [key]: record };
    this.approvedOutliers.set(updated);
    try {
      localStorage.setItem(OUTLIER_APPROVALS_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage errors
    }
    this.toastService.show(`Aprobado para publicar (${this.formatShortName(candidate.nombre)})`, 'success');
  }

  private loadOutlierApprovals(): Record<string, OutlierApprovalRecord> {
    if (typeof localStorage === 'undefined') return {};
    try {
      const raw = localStorage.getItem(OUTLIER_APPROVALS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  async openPatientDetail(row: any) {
    try {
      const all = await this.patientService.getPatients();
      const found = all.find(
        (p) =>
          (row.id && p.id === row.id) ||
          (row.email && p.email?.toLowerCase() === row.email.toLowerCase()),
      );
      if (found) {
        this.selectedPatient.set(found);
        this.displayDetail.set(true);
      } else {
        this.toastService.show('No se encontró el expediente del paciente', 'error');
      }
    } catch {
      this.toastService.show('No se pudo abrir el expediente del paciente', 'error');
    }
  }

  closeDetail() {
    this.displayDetail.set(false);
    this.selectedPatient.set(null);
  }

  onPatientSaved() {
    void this.loadOverview();
  }

  goBack() {
    this.router.navigate(['/patients']);
  }

  // Share modal launchers
  openShareSummary() {
    const scope = this.activeResultsScope();
    this.shareModalData.set({
      template: 'summary',
      periodLabel: scope.periodLabel,
      periodPreposition: scope.periodPreposition,
      isHistorical: scope.isHistorical,
      summary: {
        fatLostKg: scope.fatLostKg,
        muscleGainedKg: scope.muscleGainedKg,
        weightLostKg: scope.weightLostKg,
      },
    });
    this.shareModalOpen.set(true);
  }

  openSharePodium() {
    const scope = this.activeResultsScope();
    const resolved = this.activePodiumResolved();
    this.shareModalData.set({
      template: 'podium',
      periodLabel: scope.periodLabel,
      periodPreposition: scope.periodPreposition,
      isHistorical: scope.isHistorical,
      metric: this.podiumMetric(),
      podiumEntries: resolved.entries || [],
    });
    this.shareModalOpen.set(true);
  }

  openShareTransformation() {
    const scope = this.activeResultsScope();
    const tr = this.featuredTransformationResolved();
    if (!tr) return;
    this.shareModalData.set({
      template: 'transformation',
      periodLabel: scope.periodLabel,
      periodPreposition: scope.periodPreposition,
      isHistorical: scope.isHistorical,
      transformation: tr,
    });
    this.shareModalOpen.set(true);
  }

  openShareMilestone() {
    const scope = this.activeResultsScope();
    const ms = scope.milestones;
    const headline = ms.withGoalsCount > 0
      ? `${ms.achievedCount} de ${ms.withGoalsCount} metas alcanzadas`
      : 'Constancia clínica en progreso';
    const subtext = ms.bestMeasurementStreak
      ? `Mejor racha de seguimiento: ${ms.bestMeasurementStreak.count} mediciones continuas.`
      : 'Cada medición refleja el compromiso con tu salud.';

    this.shareModalData.set({
      template: 'milestone',
      periodLabel: scope.periodLabel,
      periodPreposition: scope.periodPreposition,
      isHistorical: scope.isHistorical,
      milestone: { headline, subtext },
    });
    this.shareModalOpen.set(true);
  }

  // Formatting & Semantic Helpers
  cleanZero(val: number | null | undefined): number {
    return cleanMetricNumber(val ?? 0, 1);
  }

  formatVal(val: number | null | undefined, unit = ''): string {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—';
    const clean = this.cleanZero(val);
    return unit ? `${clean} ${unit}` : `${clean}`;
  }

  /** Rule 4.3: Directional KPI delta (higherIsBetter determines --positive vs --attention). */
  formatKpiDelta(
    curr: number,
    prev: number | null | undefined,
    higherIsBetter: boolean,
    unit = '',
  ): { text: string; tone: 'positive' | 'attention' | 'neutral' } | null {
    if (prev === null || prev === undefined || prev === 0) return null;
    const diff = this.cleanZero(curr - prev);
    if (diff === 0) return { text: 'Igual que el mes anterior', tone: 'neutral' };
    const sign = diff > 0 ? '+' : '−';
    const favorable = higherIsBetter ? diff > 0 : diff < 0;
    return {
      text: `${sign}${Math.abs(diff)}${unit} vs. mes anterior`,
      tone: favorable ? 'positive' : 'attention',
    };
  }

  /** Rule 2.3: Screen name = First Name + First Surname (e.g. "Perla González"). */
  formatShortName(fullName: string): string {
    const parts = (fullName || 'Paciente').trim().split(/\s+/).filter(Boolean);
    if (parts.length <= 2) return parts.join(' ');
    return `${parts[0]} ${parts[1]}`;
  }

  getGoalLabel(goalType: string | null): string {
    if (goalType === 'bajar_peso') return 'Bajar peso';
    if (goalType === 'bajar_grasa') return 'Bajar % grasa';
    if (goalType === 'subir_musculo') return 'Ganar músculo';
    return 'Sin meta';
  }

  /** Rule 3.4: Subtle semantic status chip metadata. */
  getStatusLabel(row: any): string {
    if (row.dataNeedsReview) return 'Por revisar';
    switch (row.status) {
      case 'achieved': return 'Meta lograda';
      case 'almost': return 'Por lograrla';
      case 'in_progress': return 'En progreso';
      case 'stalled': return 'Estancado';
      case 'no_progress': return 'Sin progreso';
      case 'already_met_at_start': return 'Meta inicial';
      default: return 'Sin meta';
    }
  }

  getStatusTone(row: any): 'positive' | 'attention' | 'neutral' {
    if (row.dataNeedsReview) return 'attention';
    if (row.status === 'achieved' || row.status === 'almost' || row.status === 'in_progress') return 'positive';
    if (row.status === 'stalled' || row.status === 'no_progress' || row.status === 'already_met_at_start') return 'attention';
    return 'neutral';
  }

  /** Rule 3.3: Semantic sparkline color & dashed flag (<3 measurements -> neutral/dashed). */
  getSparklineStyle(row: any): { stroke: string; dashed: boolean } {
    if (!row.sparkline || row.sparkline.length < 3) {
      return { stroke: '#94A3B8', dashed: true };
    }
    if (row.dataNeedsReview || row.status === 'stalled' || row.status === 'no_progress') {
      return { stroke: 'var(--attention)', dashed: false };
    }
    if (row.status === 'achieved' || row.status === 'almost') {
      return { stroke: 'var(--positive)', dashed: false };
    }
    const isMuscle = row.goalType === 'subir_musculo';
    const goingAgainst =
      row.recentDelta !== null &&
      row.recentDelta !== undefined &&
      (isMuscle ? row.recentDelta < -0.1 : row.recentDelta > 0.1);
    if (goingAgainst) {
      return { stroke: 'var(--attention)', dashed: false };
    }
    return { stroke: 'var(--positive)', dashed: false };
  }

  getSparklinePoints(values: number[]): string {
    if (!values || values.length < 2) return '';
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const w = 68;
    const h = 22;
    return values
      .map((v, i) => {
        const x = (i / (values.length - 1)) * w;
        const y = h - ((v - min) / range) * (h - 4) - 2;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }

  getInitials(name: string): string {
    const parts = (name || 'P').trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0].toUpperCase()}.${parts[1][0].toUpperCase()}.`;
    return `${parts[0][0].toUpperCase()}.`;
  }
}
