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
import {
  SocialShareCardModalComponent,
  ShareModalData,
  PodiumMetricKey,
} from './components/social-share-card-modal/social-share-card-modal';

export type AnalyticsTab = 'gestion' | 'resultados';
export type PatientTableFilter = 'all' | 'attention' | 'achieved' | 'no_goal' | 'ending_package' | 'stale_followup';
export type EvolutionMetric = 'weight' | 'fat' | 'muscle' | 'waist';
export type EvolutionPeriod = '3m' | '6m' | '1y' | 'all';
export type ResultsPeriodMode = 'month' | 'historical';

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
  private router = inject(Router);
  private titleService = inject(Title);
  private toastService = inject(ToastService);
  public themeService = inject(ThemeService);

  // Global view state
  loading = signal<boolean>(true);
  periodSwitching = signal<boolean>(false);
  activeView = signal<AnalyticsTab>('gestion');
  overview = signal<any | null>(null);

  // Parte A (Gestión) state
  tableFilter = signal<PatientTableFilter>('all');
  searchTerm = signal<string>('');
  currentPage = signal<number>(1);
  pageSize = signal<number>(10);
  evolutionMetric = signal<EvolutionMetric>('weight');
  evolutionPeriod = signal<EvolutionPeriod>('6m');
  portfolioAccordionOpen = signal<boolean>(false);

  // Parte B (Resultados) state
  resultsPeriodMode = signal<ResultsPeriodMode>('month');
  selectedMonthKey = signal<string>('latest');
  podiumMetric = signal<PodiumMetricKey>('fat');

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

  // Latest and previous month stats for Gestión KPI comparisons
  currentMonthStats = computed(() => {
    const list = this.monthlyBreakdown();
    return list.length > 0 ? list[list.length - 1] : null;
  });

  previousMonthStats = computed(() => {
    const list = this.monthlyBreakdown();
    return list.length > 1 ? list[list.length - 2] : null;
  });

  hasAnyActionItems = computed(() => {
    const s = this.summary();
    return (s.packagesEndingSoonCount || 0) > 0 || (s.staleFollowupCount || 0) > 0 || (s.appointmentsThisWeekCount || 0) > 0;
  });

  // Filtered patients table
  filteredPatients = computed(() => {
    const rows: any[] = this.overview()?.patients || [];
    const filter = this.tableFilter();
    const term = this.searchTerm().trim().toLowerCase();

    return rows.filter((r) => {
      if (filter === 'attention') {
        const needsAttention = r.status === 'stalled' || r.dataNeedsReview || r.packageEndingSoon || (r.daysSinceLastProgress !== null && r.daysSinceLastProgress > 30);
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

  // Evolution SVG Line Chart
  lineChartData = computed(() => {
    const raw = this.evolutionSeries();
    const period = this.evolutionPeriod();
    const metric = this.evolutionMetric();

    const sliceCount = period === '3m' ? 3 : period === '6m' ? 6 : period === '1y' ? 12 : raw.length;
    const sliced = raw.slice(-sliceCount);

    const fieldMap: Record<EvolutionMetric, string> = {
      weight: 'avgWeightKg',
      fat: 'avgFatPct',
      muscle: 'avgMuscleKg',
      waist: 'avgWaistCm',
    };
    const unitMap: Record<EvolutionMetric, string> = {
      weight: 'kg',
      fat: '%',
      muscle: 'kg',
      waist: 'cm',
    };
    const metricTitleMap: Record<EvolutionMetric, string> = {
      weight: 'Peso promedio de pacientes',
      fat: '% de grasa corporal promedio',
      muscle: 'Masa muscular promedio',
      waist: 'Cintura promedio',
    };
    const colorMap: Record<EvolutionMetric, string> = {
      weight: '#C81E57',
      fat: '#D97706',
      muscle: '#0284C7',
      waist: '#059669',
    };

    const key = fieldMap[metric];
    const validPoints = sliced
      .map((item) => ({
        monthKey: item.monthKey,
        label: item.label,
        fullLabel: item.fullLabel,
        value: item[key] as number | null,
      }))
      .filter((p): p is { monthKey: string; label: string; fullLabel: string; value: number } => p.value !== null);

    if (validPoints.length < 3) {
      return {
        hasEnoughPoints: false,
        points: validPoints,
        polyline: '',
        coords: [] as Array<{ x: number; y: number; label: string; value: number }>,
        minVal: 0,
        maxVal: 0,
        unit: unitMap[metric],
        color: colorMap[metric],
        metricTitle: metricTitleMap[metric],
        deltaLabel: '',
        isFavorable: null as boolean | null,
      };
    }

    const firstPt = validPoints[0];
    const lastPt = validPoints[validPoints.length - 1];
    const rawDelta = this.cleanZero(Number((lastPt.value - firstPt.value).toFixed(1)));
    const absDelta = Math.abs(rawDelta);

    let deltaLabel = 'Sin cambios en el periodo';
    let isFavorable: boolean | null = null;
    if (rawDelta !== 0) {
      const gained = rawDelta > 0;
      if (metric === 'weight') {
        deltaLabel = gained
          ? `+${absDelta} kg de peso ganado (${firstPt.label} → ${lastPt.label})`
          : `−${absDelta} kg de peso perdido (${firstPt.label} → ${lastPt.label})`;
        isFavorable = !gained;
      } else if (metric === 'fat') {
        deltaLabel = gained
          ? `+${absDelta}% de grasa aumentada (${firstPt.label} → ${lastPt.label})`
          : `−${absDelta}% de grasa perdida (${firstPt.label} → ${lastPt.label})`;
        isFavorable = !gained;
      } else if (metric === 'muscle') {
        deltaLabel = gained
          ? `+${absDelta} kg de músculo ganado (${firstPt.label} → ${lastPt.label})`
          : `−${absDelta} kg de músculo perdido (${firstPt.label} → ${lastPt.label})`;
        isFavorable = gained;
      } else {
        deltaLabel = gained
          ? `+${absDelta} cm de cintura ganados (${firstPt.label} → ${lastPt.label})`
          : `−${absDelta} cm de cintura perdidos (${firstPt.label} → ${lastPt.label})`;
        isFavorable = !gained;
      }
    }

    const vals = validPoints.map((p) => p.value);
    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);
    const pad = Math.max(0.5, (rawMax - rawMin) * 0.15);
    const minVal = this.cleanZero(rawMin - pad);
    const maxVal = this.cleanZero(rawMax + pad);
    const range = maxVal - minVal || 1;

    const svgW = 640;
    const svgH = 200;
    const padX = 48;
    const padY = 24;
    const plotW = svgW - padX * 2;
    const plotH = svgH - padY * 2;

    const coords = validPoints.map((pt, i) => {
      const x = padX + (i / Math.max(1, validPoints.length - 1)) * plotW;
      const y = padY + plotH - ((pt.value - minVal) / range) * plotH;
      return {
        x: Number(x.toFixed(1)),
        y: Number(y.toFixed(1)),
        label: pt.label,
        value: this.cleanZero(pt.value),
      };
    });

    const polyline = coords.map((c) => `${c.x},${c.y}`).join(' ');
    return {
      hasEnoughPoints: true,
      points: validPoints,
      polyline,
      coords,
      minVal: this.cleanZero(rawMin),
      maxVal: this.cleanZero(rawMax),
      unit: unitMap[metric],
      color: colorMap[metric],
      metricTitle: metricTitleMap[metric],
      deltaLabel,
      isFavorable,
    };
  });

  // Gender Donut (fixed viewBox 0 0 120 120, r = 42, stroke = 14 -> zero clipping!)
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

  // Parte B (Resultados) selectors & computed payloads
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
        periodLabel: 'HISTÓRICO',
        periodPreposition: 'En Nutrilev',
        fatLostKg: this.cleanZero(hr?.fatLostKg || 0),
        muscleGainedKg: this.cleanZero(hr?.muscleGainedKg || 0),
        weightLostKg: this.cleanZero(hr?.weightLostKg || 0),
        podiums: hr?.podiums || { fat: null, weight: null, muscle: null },
        featuredTransformation: hr?.featuredTransformation || null,
        milestones: hr?.milestones || { achievedCount: 0, withGoalsCount: 0, bestMeasurementStreak: null, firstWin: null },
      };
    }

    const m = this.selectedResultsMonth();
    const monthName = m?.fullLabel ? m.fullLabel.split(' ')[0].toLowerCase() : 'este mes';
    return {
      isHistorical: false,
      periodLabel: (m?.fullLabel || 'ESTE MES').toUpperCase(),
      periodPreposition: `En ${monthName}`,
      fatLostKg: this.cleanZero(m?.fatLostKg || 0),
      muscleGainedKg: this.cleanZero(m?.muscleGainedKg || 0),
      weightLostKg: this.cleanZero(m?.weightLostKg || 0),
      podiums: m?.podiums || { fat: null, weight: null, muscle: null },
      featuredTransformation: m?.featuredTransformation || null,
      milestones: this.historicalResults()?.milestones || { achievedCount: 0, withGoalsCount: 0, bestMeasurementStreak: null, firstWin: null },
    };
  });

  activePodiumPayload = computed(() => {
    const metric = this.podiumMetric();
    const podiums = this.activeResultsScope().podiums;
    return podiums?.[metric] || { allEligibleCount: 0, consentedCount: 0, omittedNoConsentCount: 0, entries: [] };
  });

  // Top 3 ordered 2 - 1 - 3 for display in Resultados
  activePodiumDisplaySlots = computed(() => {
    const entries: any[] = this.activePodiumPayload().entries || [];
    if (entries.length < 3) return [];
    return [
      { rank: 2, entry: entries[1] },
      { rank: 1, entry: entries[0] },
      { rank: 3, entry: entries[2] },
    ];
  });

  ngOnInit() {
    this.titleService.setTitle('Progreso Global Clínico · Nutrilev');
    this.loadOverview();
  }

  async loadOverview() {
    this.loading.set(true);
    try {
      const data = await this.patientService.getClinicalAnalyticsOverview();
      this.overview.set(data);
    } catch (err) {
      console.error('Error loading clinical analytics:', err);
      this.toastService.show('No se pudo cargar el progreso clínico', 'error');
    } finally {
      this.loading.set(false);
    }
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

  setPageSize(size: number) {
    this.pageSize.set(Number(size) || 10);
    this.currentPage.set(1);
  }

  goToPage(page: number) {
    const clamped = Math.max(1, Math.min(this.totalPages(), page));
    this.currentPage.set(clamped);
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
    const payload = this.activePodiumPayload();
    this.shareModalData.set({
      template: 'podium',
      periodLabel: scope.periodLabel,
      periodPreposition: scope.periodPreposition,
      isHistorical: scope.isHistorical,
      metric: this.podiumMetric(),
      podiumEntries: payload.entries || [],
      omittedNoConsentCount: payload.omittedNoConsentCount || 0,
    });
    this.shareModalOpen.set(true);
  }

  openShareTransformation() {
    const scope = this.activeResultsScope();
    this.shareModalData.set({
      template: 'transformation',
      periodLabel: scope.periodLabel,
      periodPreposition: scope.periodPreposition,
      isHistorical: scope.isHistorical,
      transformation: scope.featuredTransformation,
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

  // Formatting & Data Quality helpers (Parte D)
  cleanZero(val: number | null | undefined): number {
    if (val === null || val === undefined || !Number.isFinite(val)) return 0;
    return Object.is(val, -0) || Math.abs(val) < 1e-9 ? 0 : val;
  }

  formatVal(val: number | null | undefined, unit = ''): string {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—';
    const clean = this.cleanZero(val);
    return unit ? `${clean} ${unit}` : `${clean}`;
  }

  formatComparison(curr: number, prev: number | null | undefined): string | null {
    if (prev === null || prev === undefined || prev === 0) return null;
    const diff = this.cleanZero(curr - prev);
    if (diff === 0) return 'Igual que el mes anterior';
    return `${diff > 0 ? '+' : ''}${diff} vs. mes anterior`;
  }

  getGoalLabel(goalType: string | null): string {
    if (goalType === 'bajar_peso') return 'Bajar peso';
    if (goalType === 'bajar_grasa') return 'Bajar % grasa';
    if (goalType === 'subir_musculo') return 'Ganar músculo';
    return 'Sin meta';
  }

  getStatusLabel(status: string): string {
    switch (status) {
      case 'achieved': return 'Meta lograda';
      case 'almost': return 'Por lograrla';
      case 'in_progress': return 'En progreso';
      case 'stalled': return 'Requiere atención';
      default: return 'Sin meta';
    }
  }

  getStatusBadgeClass(status: string): string {
    switch (status) {
      case 'achieved': return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300';
      case 'almost': return 'bg-amber-500/12 text-amber-700 dark:text-amber-300';
      case 'stalled': return 'bg-rose-500/12 text-rose-700 dark:text-rose-300';
      case 'in_progress': return 'bg-slate-500/10 text-nutri-text';
      default: return 'bg-slate-500/10 text-nutri-muted';
    }
  }

  getSparklineColor(row: any): string {
    if (row.status === 'achieved') return '#10B981'; // Emerald (achieved)
    if (row.status === 'almost') return '#F59E0B'; // Amber (almost achieved)

    const isMuscle = row.goalType === 'subir_musculo';
    const goingWorse =
      row.status === 'stalled' ||
      (row.recentDelta !== null &&
        row.recentDelta !== undefined &&
        (isMuscle ? row.recentDelta < -0.1 : row.recentDelta > 0.1));
    if (goingWorse) return '#EF4444'; // Red (getting worse / stalled)

    const goingBetter =
      row.recentDelta !== null &&
      row.recentDelta !== undefined &&
      (isMuscle ? row.recentDelta > 0.1 : row.recentDelta < -0.1);
    if (goingBetter) return '#10B981'; // Emerald (improving)

    return '#94A3B8'; // Neutral slate (flat / no goal)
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
