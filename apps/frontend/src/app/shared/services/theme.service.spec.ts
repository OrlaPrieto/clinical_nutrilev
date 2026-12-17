import { TestBed } from '@angular/core/testing';
import { ThemeService } from './theme.service';
import { StorageService } from './storage.service';

describe('ThemeService (2-Axis Appearance × Accent)', () => {
  let service: ThemeService;
  const store: Record<string, string> = {};

  const mockStorageService = {
    getItem: jest.fn((k: string) => store[k] ?? null),
    setItem: jest.fn((k: string, v: string) => {
      store[k] = v;
    }),
    removeItem: jest.fn((k: string) => {
      delete store[k];
    }),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(store).forEach((k) => delete store[k]);
    document.documentElement.className = '';
    document.documentElement.removeAttribute('data-theme');

    TestBed.configureTestingModule({
      providers: [
        ThemeService,
        { provide: StorageService, useValue: mockStorageService },
      ],
    });

    service = TestBed.inject(ThemeService);
    TestBed.flushEffects();
  });

  it('applies dark appearance class and persists selection', () => {
    service.setAppearance('dark');
    TestBed.flushEffects();

    expect(service.appearance()).toBe('dark');
    expect(service.isDarkMode()).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(mockStorageService.setItem).toHaveBeenCalled();
  });

  it('switches accent palettes (rose / sage / lavender) independently of light/dark mode', () => {
    service.setAppearance('dark');
    service.setAccent('sage');
    TestBed.flushEffects();

    expect(service.accent()).toBe('sage');
    expect(service.isDarkMode()).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    service.setAccent('lavender');
    TestBed.flushEffects();
    expect(service.accent()).toBe('lavender');
    expect(service.isDarkMode()).toBe(true);
  });
});
