import { Component, ChangeDetectionStrategy, input } from '@angular/core';
import { CommonModule } from '@angular/common';

export type PortalIconName =
  | 'menu-today'
  | 'shopping-list'
  | 'appointment-package'
  | 'guide-equivalents'
  | 'guide-brands'
  | 'guide-condiments'
  | 'guide-policies'
  | 'greeting-morning'
  | 'greeting-afternoon'
  | 'greeting-evening'
  | 'goal-target'
  | 'menu-pdf'
  | 'tip-hydration'
  | 'tip-portions'
  | 'tip-smart-shop';

@Component({
  selector: 'app-a-portal-icon',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './portal-icon.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PortalIconComponent {
  name = input.required<PortalIconName>();
  size = input<'sm' | 'md' | 'lg'>('md');

  get containerClasses(): string {
    const sizeMap = {
      sm: 'w-11 h-11 nutri-leaf-icon',
      md: 'w-12 h-12 nutri-leaf-icon',
      lg: 'w-14 h-14 nutri-leaf-icon-lg'
    };

    const tintMap: Record<PortalIconName, string> = {
      'menu-today': 'bg-gradient-to-br from-rose-500/15 via-pink-500/10 to-orange-400/15 border border-rose-500/20 dark:from-rose-500/20 dark:to-orange-400/15 dark:border-rose-400/25',
      'shopping-list': 'bg-gradient-to-br from-emerald-500/15 via-teal-500/10 to-lime-400/15 border border-emerald-500/20 dark:from-emerald-500/20 dark:to-teal-400/15 dark:border-emerald-400/25',
      'appointment-package': 'bg-gradient-to-br from-rose-500/15 via-pink-500/10 to-orange-400/15 border border-rose-500/20 dark:from-rose-500/20 dark:to-orange-400/15 dark:border-rose-400/25',
      'guide-equivalents': 'bg-gradient-to-br from-rose-500/15 via-pink-500/10 to-fuchsia-400/15 border border-rose-500/20 dark:from-rose-500/20 dark:to-pink-400/15 dark:border-rose-400/25',
      'guide-brands': 'bg-gradient-to-br from-amber-500/20 via-orange-400/10 to-yellow-400/15 border border-amber-500/25 dark:from-amber-500/20 dark:to-orange-400/15 dark:border-amber-400/25',
      'guide-condiments': 'bg-gradient-to-br from-emerald-500/15 via-green-400/10 to-teal-400/15 border border-emerald-500/20 dark:from-emerald-500/20 dark:to-green-400/15 dark:border-emerald-400/25',
      'guide-policies': 'bg-gradient-to-br from-rose-500/10 via-stone-400/10 to-orange-300/10 border border-nutri-border/[0.12] dark:from-rose-500/15 dark:to-white/5 dark:border-white/10',
      'greeting-morning': 'bg-gradient-to-br from-amber-400/20 via-orange-300/15 to-rose-400/15 border border-amber-400/30 dark:from-amber-400/20 dark:to-rose-400/15 dark:border-amber-400/25',
      'greeting-afternoon': 'bg-gradient-to-br from-orange-400/20 via-rose-400/15 to-amber-300/15 border border-orange-400/30 dark:from-orange-400/20 dark:to-rose-400/15 dark:border-orange-400/25',
      'greeting-evening': 'bg-gradient-to-br from-indigo-500/20 via-violet-500/15 to-sky-500/15 border border-indigo-400/30 dark:from-indigo-500/25 dark:to-violet-500/20 dark:border-indigo-400/30',
      'goal-target': 'bg-orange-50 border border-orange-200/80 dark:bg-orange-500/15 dark:border-orange-400/25',
      'menu-pdf': 'bg-gradient-to-br from-rose-500/15 via-pink-500/10 to-orange-400/15 border border-rose-500/20 dark:from-rose-500/20 dark:to-orange-400/15 dark:border-rose-400/25',
      'tip-hydration': 'bg-gradient-to-br from-sky-500/15 via-cyan-400/10 to-teal-400/15 border border-sky-500/20 dark:from-sky-500/20 dark:to-teal-400/15 dark:border-sky-400/25',
      'tip-portions': 'bg-gradient-to-br from-amber-500/15 via-orange-400/10 to-yellow-400/15 border border-amber-500/20 dark:from-amber-500/20 dark:to-orange-400/15 dark:border-amber-400/25',
      'tip-smart-shop': 'bg-gradient-to-br from-rose-500/15 via-pink-500/10 to-fuchsia-400/15 border border-rose-500/20 dark:from-rose-500/20 dark:to-pink-400/15 dark:border-rose-400/25'
    };

    return `flex items-center justify-center shrink-0 shadow-sm ${sizeMap[this.size()]} ${tintMap[this.name()]}`;
  }

  get svgClasses(): string {
    const map = {
      sm: 'w-6 h-6',
      md: 'w-7 h-7',
      lg: 'w-8 h-8'
    };
    return map[this.size()];
  }
}
