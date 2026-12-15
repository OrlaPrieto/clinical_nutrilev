import {
  cleanMetricNumber,
  evaluateGoalProgress,
  filterPodiumCandidates,
  isValidBodyFatPct,
  validatePatientPhysiology,
  PodiumCandidate,
} from '../../../../libs/shared/src/utils/metrics-rules';

describe('Clinical Metrics Rules (Phase 1.1, 1.2, 1.3)', () => {
  describe('Rule 1.1: Goal Achievement & Progress %', () => {
    it('never marks a patient with zero change (6.2% -> 6.2%, target 20%) as achieved', () => {
      const res = evaluateGoalProgress({
        goalType: 'bajar_grasa',
        initialVal: 6.2,
        latestVal: 6.2,
        targetVal: 20,
        recentDelta: 0,
        entriesCount: 3,
        daysSinceLastProgress: 5,
      });
      expect(res.status).toBe('already_met_at_start');
      expect(res.progressPct).toBe(0);
    });

    it('never marks a patient who already met the goal at start (25.5% -> 25.5%, target 28%) as achieved', () => {
      const res = evaluateGoalProgress({
        goalType: 'bajar_grasa',
        initialVal: 25.5,
        latestVal: 25.5,
        targetVal: 28,
        recentDelta: 0,
        entriesCount: 4,
        daysSinceLastProgress: 10,
      });
      expect(res.status).toBe('already_met_at_start');
      expect(res.progressPct).toBe(0);
    });

    it('returns no_progress when patient has zero change and has not met target', () => {
      const res = evaluateGoalProgress({
        goalType: 'bajar_peso',
        initialVal: 80,
        latestVal: 80,
        targetVal: 70,
        recentDelta: 0,
        entriesCount: 2,
        daysSinceLastProgress: 7,
      });
      expect(res.status).toBe('no_progress');
      expect(res.progressPct).toBe(0);
    });

    it('returns no_progress when patient has only 1 measurement', () => {
      const res = evaluateGoalProgress({
        goalType: 'bajar_peso',
        initialVal: 80,
        latestVal: 80,
        targetVal: 70,
        recentDelta: null,
        entriesCount: 1,
        daysSinceLastProgress: 2,
      });
      expect(res.status).toBe('no_progress');
      expect(res.progressPct).toBe(0);
    });

    it('marks patient as achieved when all 4 strict conditions are satisfied', () => {
      const res = evaluateGoalProgress({
        goalType: 'bajar_grasa',
        initialVal: 28,
        latestVal: 21.5,
        targetVal: 22,
        recentDelta: -1.2,
        entriesCount: 4,
        daysSinceLastProgress: 6,
      });
      expect(res.status).toBe('achieved');
      expect(res.progressPct).toBe(100);
      expect(res.hasRealChangeInDirection).toBe(true);
    });

    it('blocks achieved status if dataNeedsReview is true', () => {
      const res = evaluateGoalProgress({
        goalType: 'bajar_grasa',
        initialVal: 28,
        latestVal: 2,
        targetVal: 18,
        recentDelta: -26,
        entriesCount: 2,
        daysSinceLastProgress: 5,
        dataNeedsReview: true,
      });
      expect(res.status).not.toBe('achieved');
    });
  });

  describe('Rule 1.2: Physiological Validation', () => {
    it('flags body fat < 3% for men, < 10% for women, and > 60%', () => {
      expect(isValidBodyFatPct(2.5, 'masculino')).toBe(false);
      expect(isValidBodyFatPct(3.0, 'masculino')).toBe(true);
      expect(isValidBodyFatPct(8.2, 'femenino')).toBe(false);
      expect(isValidBodyFatPct(10.0, 'femenino')).toBe(true);
      expect(isValidBodyFatPct(65, 'femenino')).toBe(false);
    });

    it('flags impossible > 30% weight change in < 30 days', () => {
      const day = 86400000;
      const t0 = Date.now() - 15 * day;
      const t1 = Date.now();
      const res = validatePatientPhysiology(
        [
          { dateMs: t0, weight: 80, fatPct: 24, muscleKg: 32 },
          { dateMs: t1, weight: 50, fatPct: 22, muscleKg: 32 },
        ],
        'masculino',
        18,
      );
      expect(res.valid).toBe(false);
      expect(res.impossibleChangeIndices.has(1)).toBe(true);
    });

    it('flags fat goal below physiological minimum', () => {
      const res = validatePatientPhysiology(
        [{ dateMs: Date.now(), weight: 65, fatPct: 24, muscleKg: 24 }],
        'femenino',
        8,
      );
      expect(res.valid).toBe(false);
      expect(res.reasons.length).toBeGreaterThan(0);
    });
  });

  describe('Rule 1.3: Minimum Base & Outlier Detection', () => {
    const makeCandidate = (id: string, initialVal: number, relativePct: number): PodiumCandidate => ({
      id,
      nombre: `Paciente ${id}`,
      email: `${id}@test.com`,
      initialVal,
      latestVal: initialVal * (1 - relativePct / 100),
      absDelta: initialVal * (relativePct / 100),
      relativePct,
      daysElapsed: 28,
    });

    it('excludes candidates below minimum muscle base (< 20 kg)', () => {
      const res = filterPodiumCandidates(
        [
          makeCandidate('1', 15, 12), // below 20 kg base -> excluded
          makeCandidate('2', 28, 6),
          makeCandidate('3', 32, 5),
        ],
        'muscle',
        true,
      );
      expect(res.approved.map((c) => c.id)).toEqual(['2', '3']);
    });

    it('sends > 40% monthly relative change to outliersForReview queue', () => {
      const res = filterPodiumCandidates(
        [
          makeCandidate('normal1', 28, 8),
          makeCandidate('normal2', 30, 10),
          makeCandidate('normal3', 26, 6),
          makeCandidate('outlier', 32, 52),
        ],
        'fat',
        true,
      );
      expect(res.approved.map((c) => c.id)).toEqual(['normal2', 'normal1', 'normal3']);
      expect(res.outliersForReview.map((c) => c.id)).toEqual(['outlier']);
    });

    it('normalizes -0 to 0', () => {
      expect(Object.is(cleanMetricNumber(-0.00001, 1), -0)).toBe(false);
      expect(cleanMetricNumber(-0.00001, 1)).toBe(0);
    });
  });
});
