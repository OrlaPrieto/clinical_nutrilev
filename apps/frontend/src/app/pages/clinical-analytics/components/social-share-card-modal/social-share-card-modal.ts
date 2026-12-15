import { Component, ChangeDetectionStrategy, input, output, signal, computed, inject, ElementRef, ViewChild, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { A11yModule } from '@angular/cdk/a11y';
import { IconComponent } from '../../../../shared/components/atoms/icon/icon';
import { ToastService } from '../../../../shared/services/toast.service';

export type ShareTemplateType = 'podium' | 'transformation' | 'milestone' | 'summary';
export type ShareFormatType = 'feed' | 'story';
export type ShareIdentityMode = 'initials' | 'first_name' | 'full_name' | 'numbered';
export type PodiumMetricKey = 'fat' | 'weight' | 'muscle';

export interface SharePodiumEntry {
  id: string;
  nombre: string;
  initialVal: number;
  latestVal: number;
  absDelta: number;
  relativePct: number;
  daysElapsed: number;
  consentShare: boolean;
  consentScope?: string;
}

export interface ShareModalData {
  template: ShareTemplateType;
  periodLabel: string; // e.g. "DICIEMBRE 2026" or "HISTÓRICO"
  periodPreposition: string; // e.g. "En diciembre" or "En Nutrilev"
  isHistorical: boolean;
  metric?: PodiumMetricKey;
  podiumEntries?: SharePodiumEntry[];
  omittedNoConsentCount?: number;
  transformation?: {
    id: string;
    nombre: string;
    metricLabel: string;
    sign: string;
    relativePct: number;
    absDelta: number;
    initialVal: number;
    latestVal: number;
    unit: string;
    daysElapsed: number;
    consentShare: boolean;
  } | null;
  milestone?: {
    headline: string;
    subtext: string;
    patientName?: string;
    consentShare?: boolean;
  } | null;
  summary?: {
    fatLostKg: number;
    muscleGainedKg: number;
    weightLostKg: number;
  } | null;
}

@Component({
  selector: 'app-social-share-card-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, A11yModule, IconComponent],
  templateUrl: './social-share-card-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SocialShareCardModalComponent {
  private toastService = inject(ToastService);

  open = input<boolean>(false);
  data = input<ShareModalData | null>(null);
  closed = output<void>();

  @ViewChild('exportCanvas') exportCanvasRef?: ElementRef<HTMLElement>;

  format = signal<ShareFormatType>('feed');
  identityMode = signal<ShareIdentityMode>('initials');
  includeAbsoluteValues = signal<boolean>(false);
  exporting = signal<boolean>(false);

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.open()) this.closed.emit();
  }

  canvasWidth = computed(() => 1080);
  canvasHeight = computed(() => (this.format() === 'story' ? 1920 : 1350));

  /** Strictly filter podium entries to patients with explicit consent. */
  consentedPodiumTop3 = computed<SharePodiumEntry[]>(() => {
    const entries = this.data()?.podiumEntries || [];
    return entries.filter((e) => e.consentShare).slice(0, 3);
  });

  omittedCount = computed<number>(() => {
    const d = this.data();
    if (!d) return 0;
    if (d.template === 'podium') {
      const total = (d.podiumEntries || []).length;
      const consented = (d.podiumEntries || []).filter((e) => e.consentShare).length;
      return Math.max(d.omittedNoConsentCount || 0, total - consented);
    }
    if (d.template === 'transformation' && d.transformation && !d.transformation.consentShare) {
      return 1;
    }
    return 0;
  });

  /** Ordered 2 - 1 - 3 for editorial podium layout. */
  podiumSlots = computed(() => {
    const top3 = this.consentedPodiumTop3();
    const isStory = this.format() === 'story';
    const slots: Array<{
      rank: 1 | 2 | 3;
      entry: SharePodiumEntry | null;
      blockHeight: number;
      blockBg: string;
      accentText: string;
      avatarBg: string;
      avatarText: string;
    }> = [
      {
        rank: 2,
        entry: top3[1] || null,
        blockHeight: isStory ? 380 : 280,
        blockBg: '#2B2420',
        accentText: '#2B2420',
        avatarBg: '#E5DDD2',
        avatarText: '#2B2420',
      },
      {
        rank: 1,
        entry: top3[0] || null,
        blockHeight: isStory ? 540 : 400,
        blockBg: '#C81E57',
        accentText: '#C81E57',
        avatarBg: '#C81E57',
        avatarText: '#FFFFFF',
      },
      {
        rank: 3,
        entry: top3[2] || null,
        blockHeight: isStory ? 280 : 200,
        blockBg: '#6B5F58',
        accentText: '#2B2420',
        avatarBg: '#E5DDD2',
        avatarText: '#2B2420',
      },
    ];
    return slots;
  });

  canExport = computed<boolean>(() => {
    const d = this.data();
    if (!d) return false;
    if (d.template === 'podium') return this.consentedPodiumTop3().length >= 3;
    if (d.template === 'transformation') return Boolean(d.transformation && d.transformation.consentShare);
    if (d.template === 'milestone') return Boolean(d.milestone);
    if (d.template === 'summary') return Boolean(d.summary && (d.summary.fatLostKg > 0 || d.summary.muscleGainedKg > 0 || d.summary.weightLostKg > 0));
    return false;
  });

  podiumTitle = computed<string>(() => {
    const d = this.data();
    const metric = d?.metric || 'fat';
    const suffix = d?.isHistorical ? 'en Nutrilev' : 'este mes';
    if (metric === 'weight') return `Quiénes más peso corporal bajaron ${suffix}`;
    if (metric === 'muscle') return `Quiénes más masa muscular ganaron ${suffix}`;
    return `Quiénes más grasa corporal bajaron ${suffix}`;
  });

  podiumMetricSublabel = computed<string>(() => {
    const metric = this.data()?.metric || 'fat';
    if (metric === 'weight') return 'de peso corporal';
    if (metric === 'muscle') return 'de masa muscular';
    return 'de grasa corporal';
  });

  podiumSign = computed<string>(() => (this.data()?.metric === 'muscle' ? '+' : '−'));

  podiumUnit = computed<string>(() => (this.data()?.metric === 'fat' ? '%' : 'kg'));

  getInitials(name: string): string {
    const parts = (name || 'P').trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0].toUpperCase()}.${parts[1][0].toUpperCase()}.`;
    }
    return `${parts[0][0].toUpperCase()}.`;
  }

  formatPatientLabel(name: string, rank: number): string {
    const mode = this.identityMode();
    if (mode === 'numbered') return `Paciente #${rank}`;
    if (mode === 'full_name') return name.trim();
    if (mode === 'first_name') {
      return (name || 'Paciente').trim().split(/\s+/)[0];
    }
    return `Paciente ${this.getInitials(name)}`;
  }

  formatPct(val: number): string {
    const rounded = Math.round(Math.abs(val));
    return `${rounded}%`;
  }

  async downloadPng() {
    if (!this.canExport() || this.exporting()) return;
    const node = this.exportCanvasRef?.nativeElement;
    if (!node) return;

    this.exporting.set(true);
    try {
      if (typeof document !== 'undefined' && document.fonts?.ready) {
        await document.fonts.ready;
      }
      const { toPng } = await import('html-to-image');
      const dataUrl = await toPng(node, {
        width: this.canvasWidth(),
        height: this.canvasHeight(),
        pixelRatio: 1,
        cacheBust: true,
        backgroundColor: '#FAF6F0',
      });

      const d = this.data();
      const slug = `${d?.template || 'tarjeta'}-${this.format()}-${Date.now()}`.toLowerCase();
      const link = document.createElement('a');
      link.download = `nutrilev-${slug}.png`;
      link.href = dataUrl;
      link.click();

      this.toastService.show('Imagen PNG descargada correctamente', 'success');
    } catch (err) {
      console.error('Error exporting social card PNG:', err);
      this.toastService.show('No se pudo generar la imagen. Intenta de nuevo.', 'error');
    } finally {
      this.exporting.set(false);
    }
  }
}
