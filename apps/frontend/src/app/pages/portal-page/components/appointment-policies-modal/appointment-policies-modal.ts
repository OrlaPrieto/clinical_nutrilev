import { Component, input, output, signal, computed, effect, HostListener, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconComponent } from '../../../../shared/components/atoms/icon/icon';
import { Patient } from '@shared/models/interfaces';

export type PolicyModality = 'weekly' | 'biweekly';

export interface PolicyRuleItem {
  id: string;
  icon: string;
  title: string;
  description: string;
  emphasis: 'default' | 'warning' | 'benefit';
}

@Component({
  selector: 'app-appointment-policies-modal',
  standalone: true,
  imports: [CommonModule, IconComponent],
  templateUrl: './appointment-policies-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AppointmentPoliciesModalComponent {
  showModal = input<boolean>(false);
  patient = input<Patient | null>(null);

  close = output<void>();
  acknowledge = output<void>();

  activeModality = signal<PolicyModality>('weekly');

  /**
   * Detects the patient's active appointment frequency from plan_duration_days.
   * Returns 'biweekly' for 14-15 days, 'weekly' for <= 7 days, or null for other durations.
   */
  patientModality = computed<PolicyModality | null>(() => {
    const p = this.patient();
    if (!p) return null;
    const days = p.plan_duration_days != null ? Number(p.plan_duration_days) : null;
    if (days === 14 || days === 15) return 'biweekly';
    if (days != null && days > 0 && days <= 7) return 'weekly';
    if (p.plan_citas && Number(p.plan_citas) > 0 && days == null) return 'weekly';
    return null;
  });

  isBiweekly = computed(() => this.activeModality() === 'biweekly');

  policyRules = computed<PolicyRuleItem[]>(() => {
    if (this.isBiweekly()) {
      return [
        {
          id: 'frequency',
          icon: 'event_repeat',
          title: 'Frecuencia quincenal',
          description: 'Válido únicamente para citas cada 15 días (no aplazables a modalidad mensual).',
          emphasis: 'default'
        },
        {
          id: 'confirmation',
          icon: 'schedule',
          title: 'Confirmación (24 h)',
          description: 'Confirmar con al menos 24 horas de anticipación.',
          emphasis: 'default'
        },
        {
          id: 'cancellations',
          icon: 'event_busy',
          title: 'Cancelaciones y faltas',
          description: 'Cancelaciones el mismo día o faltas sin aviso se tomarán como sesión realizada.',
          emphasis: 'warning'
        },
        {
          id: 'virtual',
          icon: 'videocam',
          title: 'Modalidad Virtual',
          description: 'Si enfermas o viajas, tu cita presencial cambia a virtual para no perder tu sesión.',
          emphasis: 'benefit'
        }
      ];
    }

    return [
      {
        id: 'frequency',
        icon: 'event_repeat',
        title: 'Frecuencia semanal',
        description: 'Las consultas en precio de paquete tienen una frecuencia estrictamente semanal; no es posible agendarlas de manera quincenal.',
        emphasis: 'default'
      },
      {
        id: 'confirmation',
        icon: 'schedule',
        title: 'Confirmación (24 h)',
        description: 'Toda cita debe confirmarse con un mínimo de 24 horas de anticipación.',
        emphasis: 'default'
      },
      {
        id: 'cancellations',
        icon: 'event_busy',
        title: 'Cancelaciones',
        description: 'Las cancelaciones realizadas el mismo día se contabilizarán automáticamente como sesión asistida.',
        emphasis: 'warning'
      },
      {
        id: 'absences',
        icon: 'block',
        title: 'Inasistencias',
        description: 'Las sesiones a las que no se asista no son acumulables.',
        emphasis: 'warning'
      },
      {
        id: 'virtual',
        icon: 'videocam',
        title: 'Modalidad Virtual',
        description: 'En caso de enfermedad o encontrarse fuera de la ciudad, es posible cambiar la consulta presencial a modalidad virtual para no perder la sesión.',
        emphasis: 'benefit'
      }
    ];
  });

  readonly whatsappUrl = 'https://wa.me/526143958598';
  readonly phoneDisplay = '614 395 8598';
  readonly contactEmail = 'nutrilev@outlook.es';

  constructor() {
    effect(() => {
      if (this.showModal()) {
        this.activeModality.set(this.patientModality() ?? 'weekly');
      }
    });
  }

  @HostListener('document:keydown.escape')
  onEscapeKey() {
    if (this.showModal()) {
      this.closeModal();
    }
  }

  selectModality(modality: PolicyModality) {
    this.activeModality.set(modality);
  }

  closeModal() {
    this.close.emit();
  }

  confirmUnderstood() {
    this.acknowledge.emit();
    this.close.emit();
  }
}
