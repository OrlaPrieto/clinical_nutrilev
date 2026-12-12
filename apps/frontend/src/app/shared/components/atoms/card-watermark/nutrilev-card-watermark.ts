import { Component, ChangeDetectionStrategy, input } from '@angular/core';
import { CommonModule } from '@angular/common';

export type NutrilevWatermarkVariant = 'saludo' | 'menu' | 'super' | 'habitos' | 'meta' | 'citas';

@Component({
  selector: 'app-a-nutrilev-card-watermark',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (variant()) {
      <!-- saludo: Hoja Nutrilev -->
      @case ('saludo') {
        <svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"
             class="pointer-events-none select-none z-0 opacity-[0.07] dark:opacity-[0.09]"
             [ngClass]="customClass()">
          <path d="M24 98C18 56 46 22 104 16C98 74 64 102 24 98Z" fill="currentColor" fill-opacity="0.55" />
          <path d="M14 108C42 80 68 54 92 28" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" />
          <path d="M46 76L41 55M62 60L83 64M71 50L67 35" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
        </svg>
      }

      <!-- menu: Tazón saludable con hoja -->
      @case ('menu') {
        <svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"
             class="pointer-events-none select-none z-0 opacity-[0.07] dark:opacity-[0.09]"
             [ngClass]="customClass()">
          <path d="M18 58H102C102 82 84 100 60 100C36 100 18 82 18 58Z" fill="currentColor" fill-opacity="0.5" />
          <path d="M14 58H106M42 104H78" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" />
          <path d="M62 52C60 32 76 18 98 18C96 40 82 54 62 52Z" fill="currentColor" fill-opacity="0.4" />
          <path d="M58 56C66 46 78 34 88 26M36 46C34 38 42 32 40 24" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
        </svg>
      }

      <!-- super: Bolsa de súper con hoja -->
      @case ('super') {
        <svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"
             class="pointer-events-none select-none z-0 opacity-[0.07] dark:opacity-[0.09]"
             [ngClass]="customClass()">
          <path d="M24 46H96L90 102C89.5 106 86 109 82 109H38C34 109 30.5 106 30 102L24 46Z" fill="currentColor" fill-opacity="0.45" />
          <path d="M42 46V36C42 26 50 18 60 18C70 18 78 26 78 36V46" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" />
          <path d="M46 76L56 86L76 66" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M76 46C78 30 90 22 104 22C102 36 92 46 76 46Z" fill="currentColor" fill-opacity="0.55" />
        </svg>
      }

      <!-- habitos: Gota de bienestar y destello -->
      @case ('habitos') {
        <svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"
             class="pointer-events-none select-none z-0 opacity-[0.07] dark:opacity-[0.09]"
             [ngClass]="customClass()">
          <path d="M60 18C60 18 26 54 26 76C26 95 41 110 60 110C79 110 94 95 94 76C94 54 60 18 60 18Z" fill="currentColor" fill-opacity="0.45" />
          <path d="M42 78C42 88 50 96 60 96" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" />
          <path d="M94 22L97 31L106 34L97 37L94 46L91 37L82 34L91 31L94 22Z" fill="currentColor" fill-opacity="0.7" />
          <circle cx="28" cy="36" r="5" fill="currentColor" fill-opacity="0.5" />
        </svg>
      }

      <!-- meta: Diana y flecha de objetivo -->
      @case ('meta') {
        <svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"
             class="pointer-events-none select-none z-0 opacity-[0.07] dark:opacity-[0.09]"
             [ngClass]="customClass()">
          <circle cx="58" cy="64" r="40" fill="currentColor" fill-opacity="0.3" />
          <circle cx="58" cy="64" r="25" stroke="currentColor" stroke-width="3.5" />
          <circle cx="58" cy="64" r="9" fill="currentColor" fill-opacity="0.7" />
          <path d="M58 64L102 20M88 20H102V34" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      }

      <!-- citas: Calendario con check -->
      @case ('citas') {
        <svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"
             class="pointer-events-none select-none z-0 opacity-[0.07] dark:opacity-[0.09]"
             [ngClass]="customClass()">
          <rect x="20" y="30" width="80" height="74" rx="16" fill="currentColor" fill-opacity="0.45" />
          <path d="M20 52H100M42 18V36M78 18V36" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" />
          <path d="M44 76L55 87L78 64" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      }
    }
  `,
})
export class NutrilevCardWatermarkComponent {
  variant = input<NutrilevWatermarkVariant>('saludo');
  customClass = input<string>('absolute -bottom-4 -right-4 w-24 h-24');
}
