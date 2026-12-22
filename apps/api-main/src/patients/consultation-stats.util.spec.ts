import { computeConsultationStatsFromProgress } from './consultation-stats.util';

describe('consultation-stats.util (from patient_progress measurements)', () => {
  // Reference date: Tuesday, Dec 22, 2026 at 12:00:00 in America/Chihuahua (UTC-6)
  // ISO week: Mon Dec 21, 2026 to Sun Dec 27, 2026
  const refNow = new Date('2026-12-22T18:00:00.000Z');

  it('counts consultations and distinct patients for week, month, year, and monthlyBreakdown', () => {
    const progressRows = [
      // Same patient p1 measured twice in the current week -> 2 consultations, 1 distinct patient
      { patient_id: 'p1', date: '2026-12-21' },
      { patient_id: 'p1', date: '2026-12-23T15:00:00-06:00' },
      // Second patient p2 in the current week -> total week: 3 consultations, 2 distinct patients
      { patient_id: 'p2', date: '2026-12-22' },
      // Earlier in December (outside week): p1 again + new patient p3 -> total Dec: 5 consultations, 3 distinct patients
      { patient_id: 'p1', date: '2026-12-01' },
      { patient_id: 'p3', date: '2026-12-10' },
      // March 2026: p2 and p4 -> March: 2 consultations, 2 distinct patients
      { patient_id: 'p2', date: '2026-03-05' },
      { patient_id: 'p4', date: '2026-03-20' },
      // Previous year (Nov 2025): should NOT count toward 2026 year total, but appears in selectable monthlyBreakdown
      { patient_id: 'p5', date: '2025-11-15' },
    ];

    const stats = computeConsultationStatsFromProgress(progressRows, refNow);

    // Week (Mon Dec 21 - Sun Dec 27)
    expect(stats.weekCount).toBe(3);
    expect(stats.weekUniquePatientsCount).toBe(2);
    expect(stats.weekLabel).toBe('21–27 dic');

    // Current Month (Dec 2026)
    expect(stats.monthCount).toBe(5);
    expect(stats.monthUniquePatientsCount).toBe(3);
    expect(stats.monthLabel).toBe('Diciembre 2026');
    expect(stats.currentMonthKey).toBe('2026-12');

    // Current Year (2026): p1, p2, p3, p4 -> 7 consultations, 4 distinct patients
    expect(stats.yearCount).toBe(7);
    expect(stats.yearUniquePatientsCount).toBe(4);
    expect(stats.yearLabel).toBe('2026');

    // Monthly breakdown includes Nov 2025 (historical with data) + all 12 months of 2026
    const nov2025 = stats.monthlyBreakdown.find((m) => m.monthKey === '2025-11');
    const mar2026 = stats.monthlyBreakdown.find((m) => m.monthKey === '2026-03');
    const dec2026 = stats.monthlyBreakdown.find((m) => m.monthKey === '2026-12');
    const jan2026 = stats.monthlyBreakdown.find((m) => m.monthKey === '2026-01');

    expect(nov2025).toEqual({
      monthKey: '2025-11',
      monthIndex: 10,
      shortLabel: 'Nov',
      label: 'Noviembre 2025',
      count: 1,
      uniquePatientsCount: 1,
    });
    expect(mar2026).toEqual({
      monthKey: '2026-03',
      monthIndex: 2,
      shortLabel: 'Mar',
      label: 'Marzo 2026',
      count: 2,
      uniquePatientsCount: 2,
    });
    expect(dec2026).toEqual({
      monthKey: '2026-12',
      monthIndex: 11,
      shortLabel: 'Dic',
      label: 'Diciembre 2026',
      count: 5,
      uniquePatientsCount: 3,
    });
    expect(jan2026).toEqual({
      monthKey: '2026-01',
      monthIndex: 0,
      shortLabel: 'Ene',
      label: 'Enero 2026',
      count: 0,
      uniquePatientsCount: 0,
    });
  });

  it('does not shift YYYY-MM-DD dates on the 1st of a month into the previous month in UTC-6', () => {
    const progressRows = [
      { patient_id: 'p1', date: '2026-12-01' },
      { patient_id: 'p2', date: '2026-01-01' },
    ];

    const stats = computeConsultationStatsFromProgress(progressRows, refNow);

    expect(stats.monthCount).toBe(1);
    expect(stats.yearCount).toBe(2);
    expect(stats.monthlyBreakdown.find((m) => m.monthKey === '2026-01')?.count).toBe(1);
    expect(stats.monthlyBreakdown.find((m) => m.monthKey === '2026-12')?.count).toBe(1);
  });

  it('falls back to created_at when date is missing and ignores invalid dates', () => {
    const progressRows = [
      { patient_id: 'p1', created_at: '2026-12-22T15:00:00.000Z' },
      { patient_id: 'p2', date: 'not-a-date' },
      { patient_id: 'p3' },
    ];

    const stats = computeConsultationStatsFromProgress(progressRows, refNow);

    expect(stats.weekCount).toBe(1);
    expect(stats.weekUniquePatientsCount).toBe(1);
    expect(stats.monthCount).toBe(1);
    expect(stats.yearCount).toBe(1);
  });

  it('returns 12 zeroed months for the current year when progress list is empty', () => {
    const stats = computeConsultationStatsFromProgress([], refNow);

    expect(stats.weekCount).toBe(0);
    expect(stats.weekUniquePatientsCount).toBe(0);
    expect(stats.monthCount).toBe(0);
    expect(stats.monthUniquePatientsCount).toBe(0);
    expect(stats.yearCount).toBe(0);
    expect(stats.yearUniquePatientsCount).toBe(0);
    expect(stats.monthlyBreakdown).toHaveLength(12);
    expect(stats.monthlyBreakdown.every((m) => m.count === 0 && m.uniquePatientsCount === 0)).toBe(true);
  });
});
