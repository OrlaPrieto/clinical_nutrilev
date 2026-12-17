/**
 * Centralized, editable clinical metrics rules for Nutrilev Global Clinical Progress.
 * Shared between NestJS backend (`api-main`) and Angular frontend (`frontend`).
 */

export type NormalizedGender = 'femenino' | 'masculino' | 'otro';
export type ClinicalGoalType = 'bajar_peso' | 'bajar_grasa' | 'subir_musculo';
export type PatientClinicalStatus =
  | 'achieved'
  | 'almost'
  | 'in_progress'
  | 'stalled'
  | 'no_progress'
  | 'already_met_at_start'
  | 'no_goal';

export interface MetricsRulesConfig {
  readonly physiological: {
    readonly bodyFatMinMalePct: number;
    readonly bodyFatMinFemalePct: number;
    readonly bodyFatMinOtherPct: number;
    readonly bodyFatMaxPct: number;
    readonly maxConsecutiveVariationPct: number;
    readonly consecutiveVariationWindowDays: number;
  };
  readonly podium: {
    readonly minPatientsRequired: number;
    readonly minMeasurementsRequired: number;
    readonly minBaseFatPct: number;
    readonly minBaseMuscleKg: number;
    readonly minBaseWeightKg: number;
    readonly maxMonthlyRelativeChangePct: number;
    readonly maxStdDeviations: number;
  };
  readonly goal: {
    readonly minMeasurementsForAchieved: number;
    readonly almostProgressPct: number;
    readonly almostRemainingAbs: number;
    readonly staleDaysThreshold: number;
    readonly stalledDaysThreshold: number;
    readonly wrongDirectionDeltaThreshold: number;
    readonly meaningfulChangeEpsilon: number;
  };
}

export const METRICS_RULES: MetricsRulesConfig = {
  physiological: {
    bodyFatMinMalePct: 3,
    bodyFatMinFemalePct: 10,
    bodyFatMinOtherPct: 5,
    bodyFatMaxPct: 60,
    maxConsecutiveVariationPct: 30,
    consecutiveVariationWindowDays: 30,
  },
  podium: {
    minPatientsRequired: 3,
    minMeasurementsRequired: 2,
    minBaseFatPct: 10,
    minBaseMuscleKg: 20,
    minBaseWeightKg: 35,
    maxMonthlyRelativeChangePct: 40,
    maxStdDeviations: 3,
  },
  goal: {
    minMeasurementsForAchieved: 2,
    almostProgressPct: 75,
    almostRemainingAbs: 1.5,
    staleDaysThreshold: 30,
    stalledDaysThreshold: 45,
    wrongDirectionDeltaThreshold: 0.3,
    meaningfulChangeEpsilon: 0.05,
  },
};

export function cleanMetricNumber(val: number, decimals = 1): number {
  if (!Number.isFinite(val)) return 0;
  const rounded = Number(val.toFixed(decimals));
  return Object.is(rounded, -0) || Math.abs(rounded) < 1e-9 ? 0 : rounded;
}

export function getMinBodyFatPct(gender: NormalizedGender, rules = METRICS_RULES): number {
  if (gender === 'masculino') return rules.physiological.bodyFatMinMalePct;
  if (gender === 'femenino') return rules.physiological.bodyFatMinFemalePct;
  return rules.physiological.bodyFatMinOtherPct;
}

export function isValidBodyFatPct(
  val: number | null | undefined,
  gender: NormalizedGender,
  rules = METRICS_RULES,
): boolean {
  if (val === null || val === undefined || !Number.isFinite(val)) return false;
  const minPct = getMinBodyFatPct(gender, rules);
  return val >= minPct && val <= rules.physiological.bodyFatMaxPct;
}

export interface MeasurementPoint {
  dateMs: number;
  weight?: number | null;
  fatPct?: number | null;
  muscleKg?: number | null;
}

export interface PhysiologicalValidationResult {
  valid: boolean;
  reasons: string[];
  invalidFatIndices: Set<number>;
  impossibleChangeIndices: Set<number>;
}

/**
 * Rule 1.2: Validates physiological body fat % range, fat goal minimum,
 * and impossible consecutive weight/muscle jumps (>30% in <30 days).
 */
export function validatePatientPhysiology(
  measurements: MeasurementPoint[],
  gender: NormalizedGender,
  fatGoalPct: number | null | undefined,
  rules = METRICS_RULES,
): PhysiologicalValidationResult {
  const reasons: string[] = [];
  const invalidFatIndices = new Set<number>();
  const impossibleChangeIndices = new Set<number>();
  const minFat = getMinBodyFatPct(gender, rules);
  const maxFat = rules.physiological.bodyFatMaxPct;

  if (fatGoalPct !== null && fatGoalPct !== undefined && Number.isFinite(fatGoalPct)) {
    if (fatGoalPct < minFat || fatGoalPct > maxFat) {
      reasons.push(`Meta de grasa (${fatGoalPct}%) fuera de rango fisiológico (${minFat}%–${maxFat}%)`);
    }
  }

  for (let i = 0; i < measurements.length; i++) {
    const m = measurements[i];
    if (m.fatPct !== null && m.fatPct !== undefined && Number.isFinite(m.fatPct)) {
      if (m.fatPct < minFat || m.fatPct > maxFat) {
        invalidFatIndices.add(i);
        if (reasons.length < 3) {
          reasons.push(`% grasa (${m.fatPct}%) fuera de rango fisiológico (${minFat}%–${maxFat}%)`);
        }
      }
    }

    if (i > 0) {
      const prev = measurements[i - 1];
      const daysBetween = Math.abs(m.dateMs - prev.dateMs) / 86400000;
      if (daysBetween < rules.physiological.consecutiveVariationWindowDays) {
        if (prev.weight && m.weight && prev.weight > 0) {
          const pctDiff = (Math.abs(m.weight - prev.weight) / prev.weight) * 100;
          if (pctDiff > rules.physiological.maxConsecutiveVariationPct) {
            impossibleChangeIndices.add(i);
            reasons.push(`Variación de peso atípica (${cleanMetricNumber(pctDiff, 0)}% en ${Math.max(1, Math.round(daysBetween))} días)`);
          }
        }
        if (prev.muscleKg && m.muscleKg && prev.muscleKg > 0) {
          const pctDiff = (Math.abs(m.muscleKg - prev.muscleKg) / prev.muscleKg) * 100;
          if (pctDiff > rules.physiological.maxConsecutiveVariationPct) {
            impossibleChangeIndices.add(i);
            reasons.push(`Variación de músculo atípica (${cleanMetricNumber(pctDiff, 0)}% en ${Math.max(1, Math.round(daysBetween))} días)`);
          }
        }
      }
    }
  }

  return {
    valid: reasons.length === 0,
    reasons,
    invalidFatIndices,
    impossibleChangeIndices,
  };
}

export interface GoalEvaluationInput {
  goalType: ClinicalGoalType | null;
  initialVal: number | null;
  latestVal: number | null;
  targetVal: number | null;
  recentDelta: number | null;
  entriesCount: number;
  daysSinceLastProgress: number | null;
  dataNeedsReview?: boolean;
}

export interface GoalEvaluationResult {
  status: PatientClinicalStatus;
  progressPct: number;
  hasRealChangeInDirection: boolean;
  wasAlreadyMetAtStart: boolean;
}

/**
 * Rule 1.1: Strict "Meta lograda" evaluation.
 * Achieved ONLY if:
 *  - entriesCount >= 2
 *  - initialVal was on the "not achieved" side of targetVal
 *  - latestVal crossed or equaled targetVal
 *  - real non-zero change in the goal direction
 *  - record does not fail physiological validation
 */
export function evaluateGoalProgress(
  input: GoalEvaluationInput,
  rules = METRICS_RULES,
): GoalEvaluationResult {
  const {
    goalType,
    initialVal,
    latestVal,
    targetVal,
    recentDelta,
    entriesCount,
    daysSinceLastProgress,
    dataNeedsReview = false,
  } = input;

  if (!goalType || targetVal === null || latestVal === null || initialVal === null) {
    return {
      status: 'no_goal',
      progressPct: 0,
      hasRealChangeInDirection: false,
      wasAlreadyMetAtStart: false,
    };
  }

  const eps = rules.goal.meaningfulChangeEpsilon;
  const isGain = goalType === 'subir_musculo';
  const totalDelta = latestVal - initialVal;

  const wasAlreadyMetAtStart = isGain ? initialVal >= targetVal : initialVal <= targetVal;
  const hasRealChangeInDirection = isGain ? totalDelta > eps : totalDelta < -eps;
  const crossedTarget = isGain ? latestVal >= targetVal : latestVal <= targetVal;

  // Progress % calculation: (initial - actual) / (initial - target) for lose goals,
  // or (actual - initial) / (target - initial) for gain goals, clamped 0..100.
  // Explicitly 0 if initial already met/exceeded target.
  let progressPct = 0;
  if (!wasAlreadyMetAtStart && entriesCount >= rules.goal.minMeasurementsForAchieved) {
    const denom = isGain ? targetVal - initialVal : initialVal - targetVal;
    const numer = isGain ? latestVal - initialVal : initialVal - latestVal;
    if (denom > 0) {
      progressPct = Math.max(0, Math.min(100, Math.round((numer / denom) * 100)));
    }
  }

  // Case A: Already met at start (e.g. 6.2% -> 6.2% with target 20%, or 25.5% -> 25.5% with target 28%)
  if (wasAlreadyMetAtStart) {
    return {
      status: 'already_met_at_start',
      progressPct: 0,
      hasRealChangeInDirection,
      wasAlreadyMetAtStart: true,
    };
  }

  // Case B: Only 1 measurement — cannot be achieved or show progress yet
  if (entriesCount < rules.goal.minMeasurementsForAchieved) {
    return {
      status: 'no_progress',
      progressPct: 0,
      hasRealChangeInDirection: false,
      wasAlreadyMetAtStart: false,
    };
  }

  // Case C: Strictly achieved
  if (crossedTarget && hasRealChangeInDirection && !dataNeedsReview) {
    return {
      status: 'achieved',
      progressPct: 100,
      hasRealChangeInDirection: true,
      wasAlreadyMetAtStart: false,
    };
  }

  // Case D: Zero change at all (initial === latest)
  if (Math.abs(totalDelta) <= eps) {
    return {
      status: 'no_progress',
      progressPct: 0,
      hasRealChangeInDirection: false,
      wasAlreadyMetAtStart: false,
    };
  }

  const remainingAbs = Math.abs(latestVal - targetVal);
  const wrongDirection =
    recentDelta !== null &&
    (isGain
      ? recentDelta < -rules.goal.wrongDirectionDeltaThreshold
      : recentDelta > rules.goal.wrongDirectionDeltaThreshold);

  if (
    hasRealChangeInDirection &&
    (progressPct >= rules.goal.almostProgressPct || remainingAbs <= rules.goal.almostRemainingAbs)
  ) {
    return {
      status: 'almost',
      progressPct: Math.min(99, progressPct),
      hasRealChangeInDirection: true,
      wasAlreadyMetAtStart: false,
    };
  }

  if (
    (daysSinceLastProgress !== null && daysSinceLastProgress > rules.goal.stalledDaysThreshold) ||
    !hasRealChangeInDirection ||
    wrongDirection
  ) {
    return {
      status: 'stalled',
      progressPct: Math.min(99, progressPct),
      hasRealChangeInDirection,
      wasAlreadyMetAtStart: false,
    };
  }

  return {
    status: 'in_progress',
    progressPct: Math.min(99, progressPct),
    hasRealChangeInDirection: true,
    wasAlreadyMetAtStart: false,
  };
}

export interface PodiumCandidate {
  id: string;
  nombre: string;
  email: string;
  initialVal: number;
  latestVal: number;
  absDelta: number;
  relativePct: number;
  daysElapsed: number;
}

export interface PodiumFilterResult<T extends PodiumCandidate> {
  approved: T[];
  outliersForReview: Array<T & { outlierReason: string }>;
}

/**
 * Rule 1.3: Enforces minimum metric base and flags outliers (> 40% monthly or > 3 SD)
 * into a review queue before publication.
 */
export function filterPodiumCandidates<T extends PodiumCandidate>(
  candidates: T[],
  metric: 'fat' | 'weight' | 'muscle',
  isMonthlyScope: boolean,
  rules = METRICS_RULES,
): PodiumFilterResult<T> {
  const minBase =
    metric === 'fat'
      ? rules.podium.minBaseFatPct
      : metric === 'muscle'
        ? rules.podium.minBaseMuscleKg
        : rules.podium.minBaseWeightKg;

  // Step 1: Enforce minimum base
  const baseValid = candidates.filter((c) => c.initialVal >= minBase && c.relativePct > 0);
  if (baseValid.length === 0) {
    return { approved: [], outliersForReview: [] };
  }

  // Step 2: Compute mean & SD across base-valid candidates (only meaningful when n >= 4)
  const values = baseValid.map((c) => c.relativePct);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / values.length;
  const sd = Math.sqrt(variance);

  const approved: T[] = [];
  const outliersForReview: Array<T & { outlierReason: string }> = [];

  for (const c of baseValid) {
    const exceedsMonthlyCap =
      isMonthlyScope && c.relativePct > rules.podium.maxMonthlyRelativeChangePct;
    const exceeds3Sd =
      baseValid.length >= 4 && sd > 0 && c.relativePct > mean + rules.podium.maxStdDeviations * sd;

    if (exceedsMonthlyCap) {
      outliersForReview.push({
        ...c,
        outlierReason: `Cambio relativo (${c.relativePct}%) supera el límite mensual de ${rules.podium.maxMonthlyRelativeChangePct}%`,
      });
    } else if (exceeds3Sd) {
      outliersForReview.push({
        ...c,
        outlierReason: `Valor atípico (${c.relativePct}% supera 3 desviaciones estándar del grupo)`,
      });
    } else {
      approved.push(c);
    }
  }

  approved.sort((a, b) => b.relativePct - a.relativePct);
  outliersForReview.sort((a, b) => b.relativePct - a.relativePct);

  return { approved, outliersForReview };
}
