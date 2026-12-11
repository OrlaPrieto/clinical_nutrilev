import {
  Component,
  OnInit,
  signal,
  computed,
  inject,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { Title } from '@angular/platform-browser';
import {
  PushBroadcastService,
  BroadcastAudience,
  AudienceStatsResponse,
  BroadcastReport,
  BroadcastLogEntry,
} from '../../services/push-broadcast.service';
import { ThemeService } from '../../shared/services/theme.service';
import { ToastService } from '../../shared/services/toast.service';
import { IconComponent } from '../../shared/components/atoms/icon/icon';

interface PushTemplate {
  id: string;
  label: string;
  icon: string;
  accentClass: string;
  title: string;
  body: string;
  targetUrl: string;
  recommendedAudience?: BroadcastAudience;
}

interface TargetDestination {
  url: string;
  label: string;
  description: string;
  icon: string;
}

@Component({
  selector: 'app-push-notifications-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    DatePipe,
    IconComponent,
  ],
  templateUrl: './push-notifications.html',
  styleUrl: './push-notifications.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PushNotificationsPage implements OnInit {
  private broadcastService = inject(PushBroadcastService);
  private router = inject(Router);
  private titleService = inject(Title);
  private toastService = inject(ToastService);
  public themeService = inject(ThemeService);

  loading = signal<boolean>(true);
  sending = signal<boolean>(false);
  stats = signal<AudienceStatsResponse>({
    active: { patients: 0, devices: 0 },
    withValidMenu: { patients: 0, devices: 0 },
    all: { patients: 0, devices: 0 },
    recipients: [],
  });

  // Composer form signals
  title = signal<string>('');
  body = signal<string>('');
  targetUrl = signal<string>('/portal');
  audience = signal<BroadcastAudience>('active');
  selectedEmails = signal<Set<string>>(new Set());
  recipientSearch = signal<string>('');
  activeTemplateId = signal<string | null>(null);

  // Modal & result states
  showConfirmModal = signal<boolean>(false);
  lastReport = signal<BroadcastReport | null>(null);

  // Optional history state
  historyAvailable = signal<boolean>(false);
  historyLogs = signal<BroadcastLogEntry[]>([]);

  readonly templates: PushTemplate[] = [
    {
      id: 'new_recipe_book',
      label: 'Nuevo Recetario',
      icon: 'menu_book',
      accentClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
      title: '📖 ¡Nuevo recetario disponible!',
      body: 'Hola {{nombre}}, subimos un nuevo recetario saludable en tu sección de recursos. ¡Descúbrelo hoy!',
      targetUrl: '/portal?tab=resources',
      recommendedAudience: 'active',
    },
    {
      id: 'reminder',
      label: 'Recordatorio',
      icon: 'notifications_active',
      accentClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
      title: '⏰ Recordatorio de tu plan',
      body: '¡Hola {{nombre}}! Recuerda revisar tu menú interactivo y registrar tus hábitos diarios para seguir avanzando.',
      targetUrl: '/portal?tab=menu-ia',
      recommendedAudience: 'with_valid_menu',
    },
    {
      id: 'general_notice',
      label: 'Aviso General',
      icon: 'campaign',
      accentClass: 'bg-nutri-rose/10 text-nutri-rose',
      title: '📣 Aviso importante · Nutrilev',
      body: 'Hola {{nombre}}, te compartimos un aviso importante de consulta. Entra a tu portal para más detalles.',
      targetUrl: '/portal',
      recommendedAudience: 'active',
    },
    {
      id: 'nutrition_tip',
      label: 'Tip Nutricional',
      icon: 'spa',
      accentClass: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
      title: '✨ Tip saludable de la semana',
      body: '{{nombre}}, recuerda mantenerte hidratado y priorizar proteína y fibra en tu primera comida del día.',
      targetUrl: '/portal',
      recommendedAudience: 'all',
    },
  ];

  readonly destinations: TargetDestination[] = [
    {
      url: '/portal',
      label: 'Inicio del Portal',
      description: 'Pantalla principal del paciente',
      icon: 'home',
    },
    {
      url: '/portal?tab=menu-ia',
      label: 'Menú Interactivo IA',
      description: 'Abre directo el menú inteligente',
      icon: 'restaurant_menu',
    },
    {
      url: '/portal?tab=resources',
      label: 'Recursos y Recetarios',
      description: 'Guías, recetarios y descargables',
      icon: 'menu_book',
    },
    {
      url: '/portal?tab=plan',
      label: 'Mi Plan Actual',
      description: 'Resumen del plan y próximas citas',
      icon: 'description',
    },
    {
      url: '/portal?tab=analysis',
      label: 'Progreso y Análisis',
      description: 'Gráficas de evolución clínica',
      icon: 'monitoring',
    },
  ];

  filteredRecipients = computed(() => {
    const term = this.recipientSearch().trim().toLowerCase();
    const list = this.stats().recipients;
    if (!term) return list;
    return list.filter(
      (r) =>
        r.nombre.toLowerCase().includes(term) ||
        r.email.toLowerCase().includes(term),
    );
  });

  selectedSummary = computed(() => {
    const selected = this.selectedEmails();
    let patients = 0;
    let devices = 0;
    for (const r of this.stats().recipients) {
      if (selected.has(r.email)) {
        patients++;
        devices += r.deviceCount;
      }
    }
    return { patients, devices };
  });

  currentAudienceSummary = computed(() => {
    const s = this.stats();
    switch (this.audience()) {
      case 'active':
        return s.active;
      case 'with_valid_menu':
        return s.withValidMenu;
      case 'selected':
        return this.selectedSummary();
      case 'all':
      default:
        return s.all;
    }
  });

  currentAudienceLabel = computed(() => {
    switch (this.audience()) {
      case 'active':
        return 'Pacientes Activos';
      case 'with_valid_menu':
        return 'Con Menú Vigente';
      case 'selected':
        return 'Selección Manual';
      case 'all':
      default:
        return 'Todos los Suscritos';
    }
  });

  currentDestination = computed(() => {
    const url = this.targetUrl();
    return this.destinations.find((d) => d.url === url) || this.destinations[0];
  });

  previewTitle = computed(() => {
    const raw = this.title().trim();
    if (!raw) return 'Título de tu notificación';
    return raw.replace(/\{\{\s*nombre\s*\}\}/gi, 'María');
  });

  previewBody = computed(() => {
    const raw = this.body().trim();
    if (!raw) {
      return 'Escribe un mensaje para previsualizar cómo lo verán tus pacientes en su celular.';
    }
    return raw.replace(/\{\{\s*nombre\s*\}\}/gi, 'María');
  });

  canSubmit = computed(() => {
    const hasContent = this.title().trim().length > 0 && this.body().trim().length > 0;
    const hasDevices = this.currentAudienceSummary().devices > 0;
    return hasContent && hasDevices && !this.sending() && !this.loading();
  });

  ngOnInit() {
    this.titleService.setTitle('Notificaciones Push - Nutrilev');
    this.loadData();
  }

  async loadData() {
    this.loading.set(true);
    try {
      const [statsData, historyData] = await Promise.all([
        this.broadcastService.getAudienceStats(),
        this.broadcastService.getHistory(15),
      ]);
      this.stats.set(statsData);
      this.historyAvailable.set(historyData.available);
      this.historyLogs.set(historyData.logs || []);
    } catch (err) {
      console.error('Error loading push audience stats:', err);
      this.toastService.show('No se pudo cargar la audiencia de notificaciones push.', 'error');
    } finally {
      this.loading.set(false);
    }
  }

  goBack() {
    this.router.navigate(['/dashboard']);
  }

  applyTemplate(tpl: PushTemplate) {
    this.activeTemplateId.set(tpl.id);
    this.title.set(tpl.title);
    this.body.set(tpl.body);
    this.targetUrl.set(tpl.targetUrl);
    if (tpl.recommendedAudience) {
      this.audience.set(tpl.recommendedAudience);
    }
    this.toastService.show(`Plantilla "${tpl.label}" cargada.`, 'info');
  }

  reuseHistoryEntry(log: BroadcastLogEntry) {
    this.activeTemplateId.set(null);
    this.title.set(log.title);
    this.body.set(log.body);
    this.targetUrl.set(log.target_url || '/portal');
    if (log.audience !== 'selected') {
      this.audience.set(log.audience);
    }
    this.toastService.show('Mensaje cargado en el editor.', 'info');
  }

  insertNameToken(field: 'title' | 'body') {
    if (field === 'title') {
      const current = this.title();
      const spacer = current && !current.endsWith(' ') ? ' ' : '';
      this.title.set(`${current}${spacer}{{nombre}}`.slice(0, 120));
    } else {
      const current = this.body();
      const spacer = current && !current.endsWith(' ') ? ' ' : '';
      this.body.set(`${current}${spacer}{{nombre}}`.slice(0, 500));
    }
  }

  selectAudience(aud: BroadcastAudience) {
    this.audience.set(aud);
  }

  isRecipientSelected(email: string): boolean {
    return this.selectedEmails().has(email);
  }

  toggleRecipient(email: string) {
    const next = new Set(this.selectedEmails());
    if (next.has(email)) {
      next.delete(email);
    } else {
      next.add(email);
    }
    this.selectedEmails.set(next);
  }

  selectAllFiltered() {
    const next = new Set(this.selectedEmails());
    for (const r of this.filteredRecipients()) {
      next.add(r.email);
    }
    this.selectedEmails.set(next);
  }

  clearSelection() {
    this.selectedEmails.set(new Set());
  }

  openConfirmModal() {
    if (!this.canSubmit()) {
      if (!this.title().trim() || !this.body().trim()) {
        this.toastService.show('Escribe un título y un mensaje antes de enviar.', 'info');
      } else if (this.currentAudienceSummary().devices === 0) {
        this.toastService.show('No hay dispositivos suscritos en la audiencia seleccionada.', 'info');
      }
      return;
    }
    this.showConfirmModal.set(true);
  }

  closeConfirmModal() {
    if (this.sending()) return;
    this.showConfirmModal.set(false);
  }

  async confirmAndSend() {
    if (!this.canSubmit()) return;

    this.sending.set(true);
    try {
      const payload = {
        title: this.title().trim(),
        body: this.body().trim(),
        targetUrl: this.targetUrl(),
        audience: this.audience(),
        selectedEmails:
          this.audience() === 'selected' ? Array.from(this.selectedEmails()) : undefined,
      };

      const report = await this.broadcastService.sendBroadcast(payload);
      this.lastReport.set(report);
      this.showConfirmModal.set(false);

      if (report.delivered > 0) {
        this.toastService.show(
          `Aviso enviado a ${report.delivered} dispositivo${report.delivered === 1 ? '' : 's'}.`,
          'success',
        );
      } else {
        this.toastService.show(
          'No se pudo entregar el aviso a ningún dispositivo activo.',
          'info',
        );
      }

      // Refresh audience counts (in case dead endpoints were cleaned up) & history
      await this.loadData();
    } catch (err: any) {
      console.error('Error sending push broadcast:', err);
      const msg = err?.error?.message || 'Error al enviar la notificación push.';
      this.toastService.show(Array.isArray(msg) ? msg[0] : msg, 'error');
    } finally {
      this.sending.set(false);
    }
  }

  getAudienceBadgeLabel(aud: BroadcastAudience): string {
    switch (aud) {
      case 'active':
        return 'Activos';
      case 'with_valid_menu':
        return 'Menú vigente';
      case 'selected':
        return 'Manual';
      case 'all':
      default:
        return 'Todos';
    }
  }
}
