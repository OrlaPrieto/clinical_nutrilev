import { Component, input, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconComponent } from '../../atoms/icon/icon';
import { ThemeService } from '../../../services/theme.service';

@Component({
  selector: 'app-m-milestone-badge',
  standalone: true,
  imports: [CommonModule, IconComponent],
  template: `
    <!-- Soft Editorial Tinted Milestone Card (Matching Daily Habits Language) -->
    <div class="p-4 rounded-2xl border flex flex-row sm:flex-col items-center gap-3.5 sm:gap-3 transition-all duration-200 group relative w-full h-auto sm:h-full justify-between overflow-hidden"
         [ngClass]="{
           'cursor-pointer active:scale-[0.98] hover:shadow-md': unlocked(),
           'bg-orange-50/90 dark:bg-orange-500/[0.10] border-orange-200/80 dark:border-orange-400/25': unlocked() && id() === '25-percent',
           'bg-amber-50/90 dark:bg-amber-500/[0.10] border-amber-200/80 dark:border-amber-400/25': unlocked() && id() === 'halfway',
           'bg-teal-50/90 dark:bg-teal-500/[0.10] border-teal-200/80 dark:border-teal-400/25': unlocked() && id() === 'goal-reached',
           'opacity-85 cursor-not-allowed select-none bg-nutri-surface-elevated/80 border-nutri-border/[0.14]': !unlocked()
         }">

      <!-- Icon Emblem Container (Leaf-Shaped Warm Accent) -->
      <div class="w-12 h-12 sm:w-14 sm:h-14 nutri-leaf-icon flex items-center justify-center border transition-all duration-300 relative shrink-0 z-10"
           [ngClass]="{
             'bg-orange-500/15 border-orange-300/50 dark:border-orange-400/30': unlocked() && id() === '25-percent',
             'bg-amber-500/15 border-amber-300/50 dark:border-amber-400/30': unlocked() && id() === 'halfway',
             'bg-teal-500/15 border-teal-300/50 dark:border-teal-400/30': unlocked() && id() === 'goal-reached',
             'bg-nutri-surface border-nutri-border/[0.10]': !unlocked()
           }">

        <!-- Clean Metallic Star Emblem -->
        <div class="relative w-10 h-10 sm:w-12 sm:h-12 flex items-center justify-center transition-transform duration-300 group-hover:scale-105">
          @if (id() === '25-percent') {
            <svg viewBox="0 0 64 64" class="w-full h-full">
              <defs>
                <linearGradient id="shieldGrad25" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stop-color="#FDBA74" />
                  <stop offset="50%" stop-color="#EA580C" />
                  <stop offset="100%" stop-color="#C2410C" />
                </linearGradient>
              </defs>
              <circle cx="32" cy="32" r="27" fill="none" stroke="url(#shieldGrad25)" stroke-width="1.25" stroke-dasharray="2.5 2" opacity="0.6" />
              <circle cx="32" cy="32" r="22" fill="url(#shieldGrad25)" fill-opacity="0.14" />
              <polygon points="32,17 36.2,26.5 46,27.6 38.5,34.4 40.8,44.2 32,39.2 23.2,44.2 25.5,34.4 18,27.6 27.8,26.5" fill="url(#shieldGrad25)" />
            </svg>
          } @else if (id() === 'halfway') {
            <svg viewBox="0 0 64 64" class="w-full h-full">
              <defs>
                <linearGradient id="shieldGrad50" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stop-color="#FDE047" />
                  <stop offset="50%" stop-color="#F59E0B" />
                  <stop offset="100%" stop-color="#B45309" />
                </linearGradient>
              </defs>
              <circle cx="32" cy="32" r="27" fill="none" stroke="url(#shieldGrad50)" stroke-width="1.25" stroke-dasharray="2.5 2" opacity="0.65" />
              <circle cx="32" cy="32" r="22" fill="url(#shieldGrad50)" fill-opacity="0.16" />
              <polygon points="32,17 36.2,26.5 46,27.6 38.5,34.4 40.8,44.2 32,39.2 23.2,44.2 25.5,34.4 18,27.6 27.8,26.5" fill="url(#shieldGrad50)" />
            </svg>
          } @else if (id() === 'goal-reached') {
            <svg viewBox="0 0 64 64" class="w-full h-full">
              <defs>
                <linearGradient id="shieldGrad100" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stop-color="#5EEAD4" />
                  <stop offset="50%" stop-color="#0D9488" />
                  <stop offset="100%" stop-color="#0F766E" />
                </linearGradient>
              </defs>
              <circle cx="32" cy="32" r="27" fill="none" stroke="url(#shieldGrad100)" stroke-width="1.25" stroke-dasharray="2.5 2" opacity="0.6" />
              <circle cx="32" cy="32" r="22" fill="url(#shieldGrad100)" fill-opacity="0.14" />
              <polygon points="32,17 36.2,26.5 46,27.6 38.5,34.4 40.8,44.2 32,39.2 23.2,44.2 25.5,34.4 18,27.6 27.8,26.5" fill="url(#shieldGrad100)" />
            </svg>
          }
        </div>

        <!-- Lock Overlay for locked medals -->
        @if (!unlocked()) {
          <div class="absolute inset-0 bg-nutri-surface-elevated/75 nutri-leaf-icon flex items-center justify-center backdrop-blur-[0.5px]">
            <app-a-icon name="lock" size="16px" class="text-nutri-muted"></app-a-icon>
          </div>
        }
      </div>

      <!-- Unlocked Checkmark Badge (Top-Right) -->
      @if (unlocked()) {
        <div class="absolute top-3 right-3 w-5 h-5 bg-emerald-500 text-white rounded-full flex items-center justify-center shadow-sm animate-pop-in z-20">
          <app-a-icon name="check" size="12px"></app-a-icon>
        </div>
      }

      <!-- Content (High-Contrast Theme-Aware Text) -->
      <div class="text-left sm:text-center space-y-1 flex-1 sm:flex-initial relative z-10 min-w-0 w-full pr-3 sm:pr-0">
        <h4 class="text-xs font-extrabold uppercase tracking-wider text-left sm:text-center"
            [ngClass]="unlocked() ? 'text-nutri-text' : 'text-nutri-text/75'">
          {{ title() }}
        </h4>
        <p class="text-[11px] font-medium leading-snug text-left sm:text-center text-nutri-muted">
          {{ description() }}
        </p>
      </div>

      <!-- Action Indicator (Tablet Pill) -->
      @if (unlocked()) {
        <span class="hidden sm:inline-block text-[10px] font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-nutri-surface/85 border border-nutri-border/[0.12] text-nutri-text transition-all duration-200 relative z-10">
          Detalles ↗
        </span>
      }

      <!-- Mobile Chevron (Spaced cleanly below checkmark) -->
      @if (unlocked()) {
        <app-a-icon name="chevron_right" size="18px" class="text-nutri-muted sm:hidden shrink-0 ml-auto mt-5 z-10"></app-a-icon>
      }
    </div>
  `,
  styles: [`
    :host { display: block; width: 100%; }
    @keyframes popIn {
      from { opacity: 0; transform: scale(0.5); }
      to { opacity: 1; transform: scale(1); }
    }
    .animate-pop-in {
      animation: popIn 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
    }
  `]
})
export class MilestoneBadgeComponent {
  themeService = inject(ThemeService);
  id = input.required<string>();
  title = input.required<string>();
  description = input.required<string>();
  unlocked = input<boolean>(false);
}
