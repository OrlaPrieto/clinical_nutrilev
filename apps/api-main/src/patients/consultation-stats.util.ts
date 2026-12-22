export interface ProgressConsultationRow {
  patient_id?: string | number | null;
  date?: string | null;
  created_at?: string | null;
}

export interface MonthlyConsultationStat {
  monthKey: string;
  monthIndex: number;
  shortLabel: string;
  label: string;
  count: number;
  uniquePatientsCount: number;
}

export interface ConsultationStatsOverview {
  weekCount: number;
  weekUniquePatientsCount: number;
  weekLabel: string;
  monthCount: number;
  monthUniquePatientsCount: number;
  monthLabel: string;
  yearCount: number;
  yearUniquePatientsCount: number;
  yearLabel: string;
  currentMonthKey: string;
  monthlyBreakdown: MonthlyConsultationStat[];
}

const CHIHUAHUA_OFFSET_MINUTES = -6 * 60; // America/Chihuahua (UTC-6)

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

function toChihuahuaWallClock(date: Date): Date {
  return new Date(date.getTime() + CHIHUAHUA_OFFSET_MINUTES * 60 * 1000);
}

function formatChihuahuaISO(year: number, monthIndex: number, day: number, endOfDay: boolean): string {
  const timePart = endOfDay ? '23:59:59' : '00:00:00';
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}T${timePart}-06:00`;
}

function parseProgressDateMs(rawDate: string | null | undefined): number | null {
  if (!rawDate || typeof rawDate !== 'string') return null;
  const trimmed = rawDate.trim();
  if (!trimmed) return null;

  // Normalize date-only strings (YYYY-MM-DD) to midday in America/Chihuahua so UTC midnight never shifts back a day
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T12:00:00-06:00`
    : /^\d{4}-\d{2}-\d{2}T00:00:00/.test(trimmed)
      ? `${trimmed.substring(0, 10)}T12:00:00-06:00`
      : trimmed;

  const ms = new Date(normalized).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function buildMonthMeta(year: number, monthIndex: number) {
  const shortRaw = SPANISH_MONTHS_SHORT[monthIndex];
  const shortLabel = shortRaw.charAt(0).toUpperCase() + shortRaw.slice(1);
  return {
    monthKey: `${year}-${pad2(monthIndex + 1)}`,
    monthIndex,
    shortLabel,
    label: `${SPANISH_MONTHS_FULL[monthIndex]} ${year}`,
  };
}

export function computeConsultationStatsFromProgress(
  progressRows: ProgressConsultationRow[],
  now: Date = new Date(),
): ConsultationStatsOverview {
  const local = toChihuahuaWallClock(now);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth(); // 0..11
  const day = local.getUTCDate();
  const dayOfWeek = local.getUTCDay(); // 0=Sun, 1=Mon..6=Sat

  // ISO week (Mon-Sun)
  const daysSinceMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const weekStartLocal = new Date(Date.UTC(year, month, day - daysSinceMonday));
  const weekEndLocal = new Date(Date.UTC(year, month, day - daysSinceMonday + 6));
  const lastDayOfMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

  const weekStartMs = new Date(
    formatChihuahuaISO(
      weekStartLocal.getUTCFullYear(),
      weekStartLocal.getUTCMonth(),
      weekStartLocal.getUTCDate(),
      false,
    ),
  ).getTime();
  const weekEndMs =
    new Date(
      formatChihuahuaISO(
        weekEndLocal.getUTCFullYear(),
        weekEndLocal.getUTCMonth(),
        weekEndLocal.getUTCDate(),
        true,
      ),
    ).getTime() + 999;

  const monthStartMs = new Date(formatChihuahuaISO(year, month, 1, false)).getTime();
  const monthEndMs = new Date(formatChihuahuaISO(year, month, lastDayOfMonth, true)).getTime() + 999;

  const yearStartMs = new Date(formatChihuahuaISO(year, 0, 1, false)).getTime();
  const yearEndMs = new Date(formatChihuahuaISO(year, 11, 31, true)).getTime() + 999;

  const wsDay = weekStartLocal.getUTCDate();
  const weDay = weekEndLocal.getUTCDate();
  const wsMonth = weekStartLocal.getUTCMonth();
  const weMonth = weekEndLocal.getUTCMonth();
  const weekLabel =
    wsMonth === weMonth
      ? `${wsDay}–${weDay} ${SPANISH_MONTHS_SHORT[wsMonth]}`
      : `${wsDay} ${SPANISH_MONTHS_SHORT[wsMonth]}–${weDay} ${SPANISH_MONTHS_SHORT[weMonth]}`;

  // Pre-seed all 12 months of the current year so every month is selectable even if 0
  const monthBuckets = new Map<
    string,
    {
      monthKey: string;
      monthIndex: number;
      shortLabel: string;
      label: string;
      count: number;
      patientIds: Set<string>;
    }
  >();

  for (let mIdx = 0; mIdx < 12; mIdx++) {
    const meta = buildMonthMeta(year, mIdx);
    monthBuckets.set(meta.monthKey, {
      ...meta,
      count: 0,
      patientIds: new Set<string>(),
    });
  }

  let weekCount = 0;
  const weekPatients = new Set<string>();
  let monthCount = 0;
  const monthPatients = new Set<string>();
  let yearCount = 0;
  const yearPatients = new Set<string>();

  for (const row of progressRows || []) {
    const ms = parseProgressDateMs(row.date) ?? parseProgressDateMs(row.created_at);
    if (ms === null) continue;

    const pid =
      row.patient_id !== null && row.patient_id !== undefined && String(row.patient_id).trim() !== ''
        ? String(row.patient_id).trim()
        : null;

    if (ms >= weekStartMs && ms <= weekEndMs) {
      weekCount++;
      if (pid) weekPatients.add(pid);
    }
    if (ms >= monthStartMs && ms <= monthEndMs) {
      monthCount++;
      if (pid) monthPatients.add(pid);
    }
    if (ms >= yearStartMs && ms <= yearEndMs) {
      yearCount++;
      if (pid) yearPatients.add(pid);
    }

    const rowLocal = toChihuahuaWallClock(new Date(ms));
    const rowYear = rowLocal.getUTCFullYear();
    const rowMonthIdx = rowLocal.getUTCMonth();
    const rowMonthKey = `${rowYear}-${pad2(rowMonthIdx + 1)}`;

    let bucket = monthBuckets.get(rowMonthKey);
    if (!bucket) {
      const meta = buildMonthMeta(rowYear, rowMonthIdx);
      bucket = {
        ...meta,
        count: 0,
        patientIds: new Set<string>(),
      };
      monthBuckets.set(rowMonthKey, bucket);
    }
    bucket.count++;
    if (pid) bucket.patientIds.add(pid);
  }

  const monthlyBreakdown: MonthlyConsultationStat[] = Array.from(monthBuckets.values())
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
    .map((b) => ({
      monthKey: b.monthKey,
      monthIndex: b.monthIndex,
      shortLabel: b.shortLabel,
      label: b.label,
      count: b.count,
      uniquePatientsCount: b.patientIds.size,
    }));

  return {
    weekCount,
    weekUniquePatientsCount: weekPatients.size,
    weekLabel,
    monthCount,
    monthUniquePatientsCount: monthPatients.size,
    monthLabel: `${SPANISH_MONTHS_FULL[month]} ${year}`,
    yearCount,
    yearUniquePatientsCount: yearPatients.size,
    yearLabel: `${year}`,
    currentMonthKey: `${year}-${pad2(month + 1)}`,
    monthlyBreakdown,
  };
}
