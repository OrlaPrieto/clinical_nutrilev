import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal } from '@angular/core';
import { IconComponent } from '../../atoms/icon/icon';

@Component({
  selector: 'app-m-dish-image',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (hasImage()) {
      <button
        type="button"
        (click)="onClick()"
        [attr.aria-label]="'Ver imagen ampliada de ' + alt()"
        class="relative block w-[88px] h-[88px] sm:w-[96px] sm:h-[96px] aspect-square shrink-0 rounded-2xl overflow-hidden border border-slate-200/80 dark:border-white/10 shadow-sm bg-slate-100 dark:bg-white/[0.04] cursor-pointer group/thumb focus:outline-none focus-visible:ring-2 focus-visible:ring-nutri-rose/50 active:scale-[0.97] transition-transform">

        @if (!isLoaded()) {
          <div
            class="absolute inset-0 animate-pulse bg-gradient-to-r from-slate-100 via-slate-200/80 to-slate-100 dark:from-white/[0.03] dark:via-white/[0.08] dark:to-white/[0.03]"
            aria-hidden="true">
          </div>
        }

        <img
          [src]="src()!"
          [alt]="alt()"
          [attr.loading]="priority() ? 'eager' : 'lazy'"
          decoding="async"
          [attr.fetchpriority]="priority() ? 'high' : 'auto'"
          (load)="onLoad()"
          (error)="onError()"
          class="w-full h-full object-cover object-center transition-all duration-500 group-hover/thumb:scale-105"
          [class.opacity-0]="!isLoaded()"
          [class.opacity-100]="isLoaded()" />

        <!-- Subtle zoom affordance badge -->
        @if (isLoaded()) {
          <span
            class="pointer-events-none absolute bottom-1.5 right-1.5 w-5 h-5 rounded-full bg-black/45 backdrop-blur-sm text-white/90 flex items-center justify-center opacity-85 group-hover/thumb:opacity-100 group-hover/thumb:bg-black/65 transition-all"
            aria-hidden="true">
            <app-a-icon name="zoom_in" size="12px"></app-a-icon>
          </span>
        }
      </button>
    } @else {
      <div
        class="w-[88px] h-[88px] sm:w-[96px] sm:h-[96px] aspect-square shrink-0 rounded-2xl border flex items-center justify-center"
        [class]="fallbackBgClass()"
        aria-hidden="true">
        <app-a-icon [name]="fallbackIcon()" size="30px"></app-a-icon>
      </div>
    }
  `
})
export class DishImageComponent {
  src = input<string | null>(null);
  alt = input<string>('');
  priority = input<boolean>(false);
  fallbackIcon = input<string>('restaurant');
  fallbackBgClass = input<string>('bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20');

  imageError = output<void>();
  imageClick = output<void>();

  isLoaded = signal<boolean>(false);
  hasError = signal<boolean>(false);

  hasImage = computed(() => Boolean(this.src()) && !this.hasError());

  constructor() {
    effect(() => {
      // Reset state cleanly when src changes (e.g., switching day tabs)
      this.src();
      this.isLoaded.set(false);
      this.hasError.set(false);
    });
  }

  onLoad(): void {
    this.isLoaded.set(true);
  }

  onError(): void {
    this.hasError.set(true);
    this.imageError.emit();
  }

  onClick(): void {
    if (this.hasImage()) {
      this.imageClick.emit();
    }
  }
}
