import {
  computeAppointmentStats,
  getAppointmentStatsFetchRange,
} from './appointment-stats.util';

describe('appointment-stats.util', () => {
  // Reference date: Tuesday, Dec 22, 2026 at 12:00:00 in America/Chihuahua (UTC-6)
  // ISO week (Mon-Sun): Mon Dec 21, 2026 00:00:00-06:00 to Sun Dec 27, 2026 23:59:59.999-06:00
  // Month: Dec 1, 2026 to Dec 31, 2026
  // Year: Jan 1, 2026 to Dec 31, 2026
  const refNow = new Date('2026-12-22T18:00:00.000Z'); // 12:00 Chihuahua

  it('computes fetch range covering both the full year and the current week', () => {
    const range = getAppointmentStatsFetchRange(refNow);
    expect(range.timeMin).toBe('2026-01-01T00:00:00-06:00');
    expect(range.timeMax).toBe('2026-12-31T23:59:59-06:00');
  });

  it('extends fetch range across year boundary when the current week spans two years', () => {
    // Thursday, Dec 31, 2026 at 12:00 Chihuahua -> week is Mon Dec 28, 2026 to Sun Jan 3, 2027
    const dec31 = new Date('2026-12-31T18:00:00.000Z');
    const range = getAppointmentStatsFetchRange(dec31);
    expect(range.timeMin).toBe('2026-01-01T00:00:00-06:00');
    expect(range.timeMax).toBe('2027-01-03T23:59:59-06:00');
  });

  it('counts valid timed consultations for week, month, and year', () => {
    const events = [
      // Inside week, month, and year (Mon Dec 21, 10:00 Chihuahua)
      { id: '1', status: 'confirmed', colorId: '10', start: { dateTime: '2026-12-21T10:00:00-06:00' } },
      // Inside week, month, and year (Sun Dec 27, 18:00 Chihuahua)
      { id: '2', status: 'confirmed', colorId: '3', start: { dateTime: '2026-12-27T18:00:00-06:00' } },
      // Inside month and year, outside week (Dec 5, 09:00 Chihuahua)
      { id: '3', status: 'confirmed', colorId: '2', start: { dateTime: '2026-12-05T09:00:00-06:00' } },
      // Inside year only (March 15, 11:00 Chihuahua)
      { id: '4', status: 'confirmed', start: { dateTime: '2026-03-15T11:00:00-06:00' } },
      // Outside year (Dec 31, 2025)
      { id: '5', status: 'confirmed', start: { dateTime: '2025-12-31T16:00:00-06:00' } },
    ];

    const stats = computeAppointmentStats(events, refNow);

    expect(stats.weekCount).toBe(2);
    expect(stats.monthCount).toBe(3);
    expect(stats.yearCount).toBe(4);
    expect(stats.yearLabel).toBe('2026');
    expect(stats.monthLabel).toBe('Diciembre 2026');
    expect(stats.weekLabel).toBe('21–27 dic');
    expect(stats.source).toBe('google_calendar');
    expect(stats.monthlyBreakdown).toHaveLength(12);
    expect(stats.monthlyBreakdown[2]).toEqual({
      monthKey: '2026-03',
      monthIndex: 2,
      shortLabel: 'Mar',
      label: 'Marzo 2026',
      count: 1,
    });
    expect(stats.monthlyBreakdown[11]).toEqual({
      monthKey: '2026-12',
      monthIndex: 11,
      shortLabel: 'Dic',
      label: 'Diciembre 2026',
      count: 3,
    });
    expect(stats.monthlyBreakdown[0].count).toBe(0);
  });

  it('excludes cancelled events (colorId "11" or status "cancelled") and all-day events', () => {
    const events = [
      // Valid consultation
      { id: '1', status: 'confirmed', colorId: '10', start: { dateTime: '2026-12-22T10:00:00-06:00' } },
      // Cancelled by Tomato colorId '11'
      { id: '2', status: 'confirmed', colorId: '11', start: { dateTime: '2026-12-22T11:00:00-06:00' } },
      // Cancelled by Google Calendar status
      { id: '3', status: 'cancelled', colorId: '3', start: { dateTime: '2026-12-22T12:00:00-06:00' } },
      // All-day event (holiday / personal block, no dateTime)
      { id: '4', status: 'confirmed', start: { date: '2026-12-25' } },
    ];

    const stats = computeAppointmentStats(events, refNow);

    expect(stats.weekCount).toBe(1);
    expect(stats.monthCount).toBe(1);
    expect(stats.yearCount).toBe(1);
  });

  it('returns zeros cleanly when event list is empty', () => {
    const stats = computeAppointmentStats([], refNow);

    expect(stats.weekCount).toBe(0);
    expect(stats.monthCount).toBe(0);
    expect(stats.yearCount).toBe(0);
    expect(stats.source).toBe('google_calendar');
    expect(stats.monthlyBreakdown).toHaveLength(12);
    expect(stats.monthlyBreakdown.every((m) => m.count === 0)).toBe(true);
  });
});
