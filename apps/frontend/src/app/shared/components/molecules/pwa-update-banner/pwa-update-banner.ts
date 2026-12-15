import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PwaUpdateService } from '../../../services/pwa-update.service';
import { IconComponent } from '../../atoms/icon/icon';

@Component({
  selector: 'app-pwa-update-banner',
  standalone: true,
  imports: [CommonModule, IconComponent],
  templateUrl: './pwa-update-banner.html',
  styleUrl: './pwa-update-banner.css',
})
export class PwaUpdateBannerComponent {
  public updateService = inject(PwaUpdateService);
}
