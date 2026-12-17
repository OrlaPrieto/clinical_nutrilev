import { isWithinSeasonalWindow, SEASONAL_RECIPE_CONFIG } from './seasonal-recipe.config';

describe('isWithinSeasonalWindow (Dec 1 – Jan 6)', () => {
  it('returns true on Dec 1, Dec 25, Dec 31, Jan 1, and Jan 6', () => {
    expect(isWithinSeasonalWindow(new Date(2026, 11, 1))).toBe(true);
    expect(isWithinSeasonalWindow(new Date(2026, 11, 25))).toBe(true);
    expect(isWithinSeasonalWindow(new Date(2026, 11, 31))).toBe(true);
    expect(isWithinSeasonalWindow(new Date(2027, 0, 1))).toBe(true);
    expect(isWithinSeasonalWindow(new Date(2027, 0, 6))).toBe(true);
  });

  it('returns false outside the seasonal window (Nov 30, Jan 7, Jul 15)', () => {
    expect(isWithinSeasonalWindow(new Date(2026, 10, 30))).toBe(false);
    expect(isWithinSeasonalWindow(new Date(2027, 0, 7))).toBe(false);
    expect(isWithinSeasonalWindow(new Date(2026, 6, 15))).toBe(false);
  });

  it('exposes non-empty editable password and URL in config', () => {
    expect(SEASONAL_RECIPE_CONFIG.password.length).toBeGreaterThan(0);
    expect(SEASONAL_RECIPE_CONFIG.url).toMatch(/^https:\/\//);
  });
});
