export interface CalendarEventLike {
  id?: string | null;
  status?: string | null;
  colorId?: string | null;
  start?: {
    dateTime?: string | null;
    date?: string | null;
  } | null;
}

export interface MonthlyAppointmentCount {
  monthKey: string;
  monthIndex: number;
  shortLabel: string;
  label: string;
  count: number;
}

export interface AppointmentStatsResponse {
  weekCount: number;
  monthCount: number;
  yearCount: number;
  weekLabel: string;
  monthLabel: string;
  yearLabel: string;
  currentMonthKey: string;
  monthlyBreakdown: MonthlyAppointmentCount[];
  source: 'google_calendar' | 'unavailable';
}

const CHIHUAHUA_OFFSET_MINUTES = -6 * 60; // America/Chihuahua is permanently UTC-6

const SPANISH_MONTHS_FULL = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const SPANISH_MONTHS_SHORT = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/**
 * Converts a UTC Date into virtual-UTC components representing local time in America/Chihuahua (UTC-6).
 */
function toChihuahuaWallClock(date: Date): Date {
  return new Date(date.getTime() + CHIHUAHUA_OFFSET_MINUTES * 60 * 1000);
}

function formatChihuahuaISO(year: number, monthIndex: number, day: number, endOfDay: boolean): string {
  const timePart = endOfDay ? '23:59:59' : '00:00:00';
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}T${timePart}-06:00`;
}

function computeChihuahuaBoundaries(now: Date = new Date()) {
  const local = toChihuahuaWallClock(now);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth(); // 0..11
  const day = local.getUTCDate();
  const dayOfWeek = local.getUTCDay(); // 0=Sun, 1=Mon..6=Sat

  // ISO week: Monday to Sunday
  const daysSinceMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const weekStartLocal = new Date(Date.UTC(year, month, day - daysSinceMonday));
  const weekEndLocal = new Date(Date.UTC(year, month, day - daysSinceMonday + 6));

  const lastDayOfMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

  const weekStartIso = formatChihuahuaISO(
    weekStartLocal.getUTCFullYear(),
    weekStartLocal.getUTCMonth(),
    weekStartLocal.getUTCDate(),
    false,
  );
  const weekEndIso = formatChihuahuaISO(
    weekEndLocal.getUTCFullYear(),
    weekEndLocal.getUTCMonth(),
    weekEndLocal.getUTCDate(),
    true,
  );

  const monthStartIso = formatChihuahuaISO(year, month, 1, false);
  const monthEndIso = formatChihuahuaISO(year, month, lastDayOfMonth, true);

  const yearStartIso = formatChihuahuaISO(year, 0, 1, false);
  const yearEndIso = formatChihuahuaISO(year, 11, 31, true);

  const wsDay = weekStartLocal.getUTCDate();
  const weDay = weekEndLocal.getUTCDate();
  const wsMonth = weekStartLocal.getUTCMonth();
  const weMonth = weekEndLocal.getUTCMonth();
  const weekLabel =
    wsMonth === weMonth
      ? `${wsDay}–${weDay} ${SPANISH_MONTHS_SHORT[wsMonth]}`
      : `${wsDay} ${SPANISH_MONTHS_SHORT[wsMonth]}–${weDay} ${SPANISH_MONTHS_SHORT[weMonth]}`;

  return {
    year,
    month,
    currentMonthKey: `${year}-${pad2(month + 1)}`,
    weekStartMs: new Date(weekStartIso).getTime(),
    weekEndMs: new Date(weekEndIso).getTime() + 999,
    monthStartMs: new Date(monthStartIso).getTime(),
    monthEndMs: new Date(monthEndIso).getTime() + 999,
    yearStartMs: new Date(yearStartIso).getTime(),
    yearEndMs: new Date(yearEndIso).getTime() + 999,
    weekStartIso,
    weekEndIso,
    yearStartIso,
    yearEndIso,
    weekLabel,
    monthLabel: `${SPANISH_MONTHS_FULL[month]} ${year}`,
    yearLabel: `${year}`,
  };
}

function createEmptyMonthlyBreakdown(year: number): MonthlyAppointmentCount[] {
  return SPANISH_MONTHS_FULL.map((fullName, monthIndex) => {
    const shortRaw = SPANISH_MONTHS_SHORT[monthIndex];
    const shortLabel = shortRaw.charAt(0).toUpperCase() + shortRaw.slice(1);
    return {
      monthKey: `${year}-${pad2(monthIndex + 1)}`,
      monthIndex,
      shortLabel,
      label: `${fullName} ${year}`,
      count: 0,
    };
  });
}

export function getAppointmentStatsFetchRange(now: Date = new Date()): {
  timeMin: string;
  timeMax: string;
} {
  const b = computeChihuahuaBoundaries(now);
  const timeMin = b.weekStartMs < b.yearStartMs ? b.weekStartIso : b.yearStartIso;
  const timeMax = b.weekEndMs > b.yearEndMs ? b.weekEndIso : b.yearEndIso;
  return { timeMin, timeMax };
}

export function buildUnavailableAppointmentStats(now: Date = new Date()): AppointmentStatsResponse {
  const b = computeChihuahuaBoundaries(now);
  return {
    weekCount: 0,
    monthCount: 0,
    yearCount: 0,
    weekLabel: b.weekLabel,
    monthLabel: b.monthLabel,
    yearLabel: b.yearLabel,
    currentMonthKey: b.currentMonthKey,
    monthlyBreakdown: createEmptyMonthlyBreakdown(b.year),
    source: 'unavailable',
  };
}

export function computeAppointmentStats(
  events: CalendarEventLike[],
  now: Date = new Date(),
): AppointmentStatsResponse {
  const b = computeChihuahuaBoundaries(now);
  const monthlyBreakdown = createEmptyMonthlyBreakdown(b.year);
  let weekCount = 0;
  let monthCount = 0;
  let yearCount = 0;

  for (const event of events) {
    // Exclude cancelled consultations (Google status or Tomato colorId '11')
    if (event.status === 'cancelled' || event.colorId === '11') {
      continue;
    }

    // Only count timed appointments (exclude all-day holidays / personal blocks)
    const startDateTime = event.start?.dateTime;
    if (!startDateTime) {
      continue;
    }

    const startMs = new Date(startDateTime).getTime();
    if (Number.isNaN(startMs)) {
      continue;
    }

    if (startMs >= b.weekStartMs && startMs <= b.weekEndMs) {
      weekCount++;
    }
    if (startMs >= b.monthStartMs && startMs <= b.monthEndMs) {
      monthCount++;
    }
    if (startMs >= b.yearStartMs && startMs <= b.yearEndMs) {
      yearCount++;
      const localStart = toChihuahuaWallClock(new Date(startMs));
      const mIdx = localStart.getUTCMonth();
      if (monthlyBreakdown[mIdx]) {
        monthlyBreakdown[mIdx].count++;
      }
    }
  }

  return {
    weekCount,
    monthCount,
    yearCount,
    weekLabel: b.weekLabel,
    monthLabel: b.monthLabel,
    yearLabel: b.yearLabel,
    currentMonthKey: b.currentMonthKey,
    monthlyBreakdown,
    source: 'google_calendar',
  };
}
