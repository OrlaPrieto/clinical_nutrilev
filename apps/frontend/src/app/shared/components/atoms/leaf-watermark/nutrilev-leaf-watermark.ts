import { Component, ChangeDetectionStrategy, input } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-a-nutrilev-leaf-watermark',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      class="pointer-events-none select-none opacity-[0.07] dark:opacity-[0.09]"
      [ngClass]="customClass()">
      <path d="M24 98C18 56 46 22 104 16C98 74 64 102 24 98Z" fill="currentColor" fill-opacity="0.55" />
      <path d="M14 108C42 80 68 54 92 28" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" />
      <path d="M46 76L41 55M62 60L83 64M71 50L67 35" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
    </svg>
  `,
})
export class NutrilevLeafWatermarkComponent {
  customClass = input<string>('absolute -bottom-4 -right-4 w-24 h-24');
}
