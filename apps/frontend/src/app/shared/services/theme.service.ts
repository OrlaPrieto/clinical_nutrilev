import { Injectable, signal, computed, effect, inject } from '@angular/core';
import { StorageService } from './storage.service';

export type AppearanceMode = 'light' | 'dark' | 'system';
export type AccentPalette = 'rose' | 'sage' | 'lavender';
/** @deprecated Use AppearanceMode + AccentPalette instead. Kept for backward compatibility. */
export type ThemeType = 'light' | 'dark' | 'vibrant' | 'purple';

export interface AppearanceOption {
  readonly id: AppearanceMode;
  readonly label: string;
  readonly icon: string;
}

export interface AccentOption {
  readonly id: AccentPalette;
  readonly label: string;
  readonly description: string;
  readonly swatchLight: string;
  readonly swatchDark: string;
  readonly bgLight: string;
  readonly bgDark: string;
  readonly surfaceLight: string;
  readonly surfaceDark: string;
  readonly metaColorLight: string;
  readonly metaColorDark: string;
}

export const THEME_APPEARANCES: readonly AppearanceOption[] = [
  { id: 'light', label: 'Claro', icon: 'light_mode' },
  { id: 'dark', label: 'Oscuro', icon: 'dark_mode' },
  { id: 'system', label: 'Auto', icon: 'contrast' },
];

export const THEME_ACCENTS: readonly AccentOption[] = [
  {
    id: 'rose',
    label: 'Clásico',
    description: 'Rosa Nutrilev',
    swatchLight: '#D81B60',
    swatchDark: '#E11D62',
    bgLight: '#faf9f6',
    bgDark: '#0f0f12',
    surfaceLight: '#ffffff',
    surfaceDark: '#18181d',
    metaColorLight: '#faf9f6',
    metaColorDark: '#0f0f12',
  },
  {
    id: 'sage',
    label: 'Salvia',
    description: 'Verde orgánico',
    swatchLight: '#4A6B5D',
    swatchDark: '#3D8B6E',
    bgLight: '#f6faf7',
    bgDark: '#0d1210',
    surfaceLight: '#ffffff',
    surfaceDark: '#151c19',
    metaColorLight: '#f6faf7',
    metaColorDark: '#0d1210',
  },
  {
    id: 'lavender',
    label: 'Lavanda',
    description: 'Índigo zen',
    swatchLight: '#5C6BC0',
    swatchDark: '#6366F1',
    bgLight: '#f8f8fc',
    bgDark: '#0e0f17',
    surfaceLight: '#ffffff',
    surfaceDark: '#171824',
    metaColorLight: '#f8f8fc',
    metaColorDark: '#0e0f17',
  },
];

@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  private storage = inject(StorageService);

  private readonly APPEARANCE_KEY = 'nutrilev-appearance-v3';
  private readonly ACCENT_KEY = 'nutrilev-accent-v3';
  private readonly LEGACY_THEME_KEY = 'nutrilev-theme-v2';

  readonly appearances = THEME_APPEARANCES;
  readonly accents = THEME_ACCENTS;

  private systemPrefersDark = signal<boolean>(this.readSystemDarkPreference());
  private hasInitialized = false;

  // Decoupled 2-axis state
  appearance = signal<AppearanceMode>(this.getInitialAppearance());
  accent = signal<AccentPalette>(this.getInitialAccent());

  // Derived signals
  isDarkMode = computed<boolean>(() => {
    const mode = this.appearance();
    return mode === 'system' ? this.systemPrefersDark() : mode === 'dark';
  });

  resolvedAppearance = computed<'light' | 'dark'>(() =>
    this.isDarkMode() ? 'dark' : 'light'
  );

  /** Backward-compatible computed signal reflecting the legacy single-axis ThemeType. */
  theme = computed<ThemeType>(() => {
    if (this.isDarkMode()) return 'dark';
    const acc = this.accent();
    if (acc === 'sage') return 'vibrant';
    if (acc === 'lavender') return 'purple';
    return 'light';
  });

  constructor() {
    this.listenToSystemColorScheme();

    effect(() => {
      const mode = this.appearance();
      const acc = this.accent();
      const dark = this.isDarkMode();
      this.applyTheme(mode, acc, dark, this.hasInitialized);
      this.hasInitialized = true;
    });
  }

  setAppearance(mode: AppearanceMode) {
    this.appearance.set(mode);
  }

  setAccent(palette: AccentPalette) {
    this.accent.set(palette);
  }

  toggleDarkMode() {
    this.appearance.set(this.isDarkMode() ? 'light' : 'dark');
  }

  /** Backward-compatible setter for legacy callers. */
  setTheme(newTheme: ThemeType) {
    switch (newTheme) {
      case 'dark':
        this.appearance.set('dark');
        break;
      case 'vibrant':
        this.appearance.set('light');
        this.accent.set('sage');
        break;
      case 'purple':
        this.appearance.set('light');
        this.accent.set('lavender');
        break;
      case 'light':
      default:
        this.appearance.set('light');
        this.accent.set('rose');
        break;
    }
  }

  getExportBackgroundColor(): string {
    const acc = this.accents.find((a) => a.id === this.accent()) ?? this.accents[0];
    return this.isDarkMode() ? acc.bgDark : acc.surfaceLight;
  }

  private readSystemDarkPreference(): boolean {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  private listenToSystemColorScheme() {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      this.systemPrefersDark.set(event.matches);
    };
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', onChange);
    }
  }

  private getInitialAppearance(): AppearanceMode {
    const saved = this.storage.getItem<AppearanceMode>(this.APPEARANCE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved;
    }
    const legacy = this.storage.getItem<ThemeType>(this.LEGACY_THEME_KEY);
    if (legacy === 'dark') return 'dark';
    return 'light';
  }

  private getInitialAccent(): AccentPalette {
    const saved = this.storage.getItem<AccentPalette>(this.ACCENT_KEY);
    if (saved === 'rose' || saved === 'sage' || saved === 'lavender') {
      return saved;
    }
    const legacy = this.storage.getItem<ThemeType>(this.LEGACY_THEME_KEY);
    if (legacy === 'vibrant') return 'sage';
    if (legacy === 'purple') return 'lavender';
    return 'rose';
  }

  private applyTheme(
    mode: AppearanceMode,
    acc: AccentPalette,
    isDark: boolean,
    animate: boolean
  ) {
    const root = document.documentElement;
    const accentMeta = this.accents.find((a) => a.id === acc) ?? this.accents[0];
    const metaColor = isDark ? accentMeta.metaColorDark : accentMeta.metaColorLight;

    const commitDomUpdate = () => {
      root.classList.remove('theme-vibrant', 'theme-purple', 'theme-soft');
      root.classList.toggle('dark', isDark);
      root.setAttribute('data-accent', acc);

      const metaThemeColor = document.querySelector('meta[name="theme-color"]');
      if (metaThemeColor) {
        metaThemeColor.setAttribute('content', metaColor);
      }
    };

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const docWithVT = document as Document & {
      startViewTransition?: (cb: () => void) => unknown;
    };

    if (animate && !prefersReducedMotion && typeof docWithVT.startViewTransition === 'function') {
      docWithVT.startViewTransition(() => {
        commitDomUpdate();
      });
    } else {
      root.classList.add('no-transitions');
      commitDomUpdate();
      void window.getComputedStyle(root).opacity;
      setTimeout(() => {
        root.classList.remove('no-transitions');
      }, 0);
    }

    // Persist decoupled preferences
    this.storage.setItem(this.APPEARANCE_KEY, mode);
    this.storage.setItem(this.ACCENT_KEY, acc);
  }
}
