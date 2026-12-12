import { Component, input, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconComponent } from '../../atoms/icon/icon';
import { getMilestoneIllustration } from '../../../constants/nutri-illustrations';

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

      <!-- Free-Floating Watercolor Medal (Unlocked) or Neutral Lock Container (Locked) -->
      @if (unlocked()) {
        <img [src]="medalIllustration()"
             [alt]="title()"
             width="64"
             height="64"
             class="w-14 h-14 sm:w-16 sm:h-16 object-contain shrink-0 relative z-10 pointer-events-none select-none transition-transform duration-300 group-hover:scale-105 drop-shadow-[0_4px_10px_rgba(0,0,0,0.12)] dark:drop-shadow-[0_6px_14px_rgba(0,0,0,0.45)]">
      } @else {
        <div class="w-12 h-12 sm:w-14 sm:h-14 nutri-leaf-icon flex items-center justify-center border bg-nutri-surface border-nutri-border/[0.10] relative shrink-0 z-10">
          <app-a-icon name="lock" size="18px" class="text-nutri-muted"></app-a-icon>
        </div>
      }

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
  id = input.required<string>();
  title = input.required<string>();
  description = input.required<string>();
  unlocked = input<boolean>(false);

  medalIllustration = computed<string>(() => getMilestoneIllustration(this.id()));
}
