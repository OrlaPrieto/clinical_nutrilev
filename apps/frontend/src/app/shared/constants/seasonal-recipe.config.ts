/**
 * Editable configuration for the seasonal recipe book strip on the patient Today screen.
 * Update title, password, URL, and date window each season without touching component code.
 */
export interface SeasonalRecipeConfig {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly badge: string;
  readonly chipLabel: string;
  readonly helperText: string;
  readonly ctaLabel: string;
  readonly url: string;
  readonly password: string;
  readonly bannerImage: string;
  readonly storageKey: string;
  /** Inclusive calendar window (1-based month and day). Supports year wraparound (e.g., Dec 1 -> Jan 6). */
  readonly window: {
    readonly startMonth: number;
    readonly startDay: number;
    readonly endMonth: number;
    readonly endDay: number;
  };
}

export const SEASONAL_RECIPE_CONFIG: SeasonalRecipeConfig = {
  id: 'christmas-2026',
  title: 'Recetario Navideño 2026',
  subtitle: 'Platillos deliciosos y equilibrados',
  badge: 'Especial de Temporada',
  chipLabel: 'Recetario',
  helperText: 'Usa esta contraseña al abrir la página.',
  ctaLabel: 'Abrir recetario',
  url: 'https://www.nutrilevnutricion.com/recetario-navideno-2026',
  password: 'Cuidandomeal100',
  bannerImage: '/images/christmas-recipe-banner.jpg',
  storageKey: 'nutrilev-seasonal-recipe-minimized-2026',
  window: {
    startMonth: 12,
    startDay: 1,
    endMonth: 1,
    endDay: 6,
  },
};

/**
 * Checks whether a given date falls inside the configured seasonal calendar window.
 * Handles windows that cross the year boundary (e.g. Dec 1 through Jan 6).
 */
export function isWithinSeasonalWindow(
  date: Date = new Date(),
  config: SeasonalRecipeConfig = SEASONAL_RECIPE_CONFIG
): boolean {
  const month = date.getMonth() + 1; // 1..12
  const day = date.getDate(); // 1..31
  const current = month * 100 + day;
  const start = config.window.startMonth * 100 + config.window.startDay;
  const end = config.window.endMonth * 100 + config.window.endDay;

  if (start <= end) {
    return current >= start && current <= end;
  }
  // Wraps across New Year (e.g. 1201..1231 or 0101..0106)
  return current >= start || current <= end;
}
