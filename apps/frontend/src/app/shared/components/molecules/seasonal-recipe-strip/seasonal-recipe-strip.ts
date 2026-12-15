import { Component, ChangeDetectionStrategy, input, output, signal, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconComponent } from '../../atoms/icon/icon';
import { BottomSheetComponent } from '../bottom-sheet/bottom-sheet';
import {
  SEASONAL_RECIPE_CONFIG,
  SeasonalRecipeConfig,
  isWithinSeasonalWindow,
} from '../../../constants/seasonal-recipe.config';
import { ToastService } from '../../../services/toast.service';
import { AnalyticsService } from '../../../services/analytics.service';

@Component({
  selector: 'app-m-seasonal-recipe-strip',
  standalone: true,
  imports: [CommonModule, IconComponent, BottomSheetComponent],
  templateUrl: './seasonal-recipe-strip.html',
  styleUrl: './seasonal-recipe-strip.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SeasonalRecipeStripComponent {
  private toastService = inject(ToastService);
  private analytics = inject(AnalyticsService);

  enabled = input<boolean>(true);
  patientEmail = input<string | undefined>(undefined);
  config = input<SeasonalRecipeConfig>(SEASONAL_RECIPE_CONFIG);

  sheetOpenChange = output<boolean>();

  isSheetOpen = signal<boolean>(false);
  copiedPassword = signal<boolean>(false);
  isMinimized = signal<boolean>(this.readMinimizedPreference());

  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;

  /** Only renders when enabled AND current date is inside the configured seasonal window (Dec 1 – Jan 6). */
  isVisible = computed<boolean>(() => {
    if (!this.enabled()) return false;
    return isWithinSeasonalWindow(new Date(), this.config());
  });

  openSheet() {
    this.isSheetOpen.set(true);
    this.sheetOpenChange.emit(true);
  }

  closeSheet() {
    this.isSheetOpen.set(false);
    this.sheetOpenChange.emit(false);
  }

  minimizeStrip() {
    this.isMinimized.set(true);
    this.triggerHaptic(8);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(this.config().storageKey, '1');
      } catch {
        // Ignore storage quota / privacy mode errors
      }
    }
  }

  async copyPassword(showToast = false) {
    const password = this.config().password;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(password);
      } else {
        const tempInput = document.createElement('input');
        tempInput.value = password;
        document.body.appendChild(tempInput);
        tempInput.select();
        document.execCommand('copy');
        document.body.removeChild(tempInput);
      }

      this.copiedPassword.set(true);
      this.triggerHaptic(10);

      if (showToast) {
        this.toastService.show('Contraseña copiada. Pégala al entrar al recetario.', 'success', 3000);
      }

      if (this.copyResetTimer) {
        clearTimeout(this.copyResetTimer);
      }
      this.copyResetTimer = setTimeout(() => {
        this.copiedPassword.set(false);
        this.copyResetTimer = null;
      }, 2000);
    } catch (err) {
      console.warn('Could not copy seasonal recipe password:', err);
    }
  }

  onOpenRecipeUrl(event?: Event) {
    const url = this.config().url;
    void this.copyPassword(true);
    this.analytics.logEvent('open_christmas_recipe_book', {
      patient_email: this.patientEmail(),
      seasonal_id: this.config().id,
    });

    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;

    if (!isStandalone) return;

    const ua = navigator.userAgent || '';
    const strippedUrl = url.replace(/^https?:\/\//, '');
    if (/Android/i.test(ua)) {
      event?.preventDefault();
      const fallback = encodeURIComponent(url);
      window.location.href = `intent://${strippedUrl}#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=${fallback};end`;
    } else if (/iPhone|iPad|iPod/i.test(ua)) {
      event?.preventDefault();
      window.location.href = `x-safari-https://${strippedUrl}`;
    }
  }

  private readMinimizedPreference(): boolean {
    if (typeof localStorage === 'undefined') return false;
    try {
      return localStorage.getItem(SEASONAL_RECIPE_CONFIG.storageKey) === '1';
    } catch {
      return false;
    }
  }

  private triggerHaptic(durationMs: number) {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(durationMs);
    }
  }
}
