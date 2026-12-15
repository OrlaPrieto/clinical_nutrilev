import { Component, ChangeDetectionStrategy, input, output, signal, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { A11yModule } from '@angular/cdk/a11y';
import { IconComponent } from '../../atoms/icon/icon';

@Component({
  selector: 'app-m-bottom-sheet',
  standalone: true,
  imports: [CommonModule, A11yModule, IconComponent],
  templateUrl: './bottom-sheet.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BottomSheetComponent {
  open = input<boolean>(false);
  title = input<string>('');
  subtitle = input<string>('');
  icon = input<string | undefined>(undefined);
  maxHeight = input<string>('90vh');
  zIndexClass = input<string>('z-[105]');
  showHeader = input<boolean>(true);
  padded = input<boolean>(true);
  maxWidthClass = input<string>('sm:max-w-lg');

  closed = output<void>();

  dragOffset = signal<number>(0);
  isDragging = signal<boolean>(false);

  private dragStartY = 0;

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.open()) {
      this.close();
    }
  }

  close() {
    this.dragOffset.set(0);
    this.isDragging.set(false);
    this.closed.emit();
  }

  onHandleTouchStart(event: TouchEvent) {
    this.dragStartY = event.touches[0].clientY;
    this.isDragging.set(true);
  }

  onHandleTouchMove(event: TouchEvent) {
    if (!this.isDragging()) return;
    const delta = event.touches[0].clientY - this.dragStartY;
    if (delta > 0) {
      this.dragOffset.set(delta);
    }
  }

  onHandleTouchEnd() {
    if (!this.isDragging()) return;
    const offset = this.dragOffset();
    this.isDragging.set(false);
    if (offset > 90) {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(12);
      }
      this.close();
    } else {
      this.dragOffset.set(0);
    }
  }
}
