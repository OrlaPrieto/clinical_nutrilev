import { Component, ChangeDetectionStrategy, input, signal } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { Patient, PatientProgress } from '@shared/models/interfaces';
import { IconComponent } from '../../../../shared/components/atoms/icon/icon';

interface MetricTooltipItem {
  key: string;
  label: string;
  value: string | number | null | undefined;
  unit?: string;
  icon: string;
  iconClass: string;
  tooltip?: string;
}

@Component({
  selector: 'app-portal-body-analysis',
  standalone: true,
  imports: [CommonModule, DatePipe, IconComponent],
  templateUrl: './portal-body-analysis.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PortalBodyAnalysisComponent {
  progress = input.required<PatientProgress>();
  patient = input<Patient | null>(null);

  hoveredPart = signal<string | null>(null);
  activeTooltip = signal<string | null>(null);

  togglePart(part: string) {
    this.hoveredPart.set(this.hoveredPart() === part ? null : part);
  }

  toggleTooltip(key: string) {
    this.activeTooltip.set(this.activeTooltip() === key ? null : key);
  }

  get mainMetrics(): MetricTooltipItem[] {
    const p = this.progress();
    return [
      {
        key: 'masa_grasa',
        label: 'Masa grasa',
        value: p.masa_grasa,
        unit: 'kg',
        icon: 'local_fire_department',
        iconClass: 'bg-orange-500/15 text-orange-600 dark:text-orange-400'
      },
      {
        key: 'gv',
        label: 'Grasa visceral',
        value: p.gv,
        icon: 'local_fire_department',
        iconClass: 'bg-orange-500/15 text-orange-600 dark:text-orange-400',
        tooltip: 'Grasa almacenada alrededor de los órganos internos; mantenerla baja protege tu salud metabólica.'
      },
      {
        key: 'muscle_mass',
        label: 'Músculo esquelético',
        value: p.muscle_mass,
        unit: 'kg',
        icon: 'fitness_center',
        iconClass: 'bg-teal-500/15 text-teal-600 dark:text-teal-400'
      },
      {
        key: 'masa_magra',
        label: 'Masa magra',
        value: p.masa_magra,
        unit: 'kg',
        icon: 'fitness_center',
        iconClass: 'bg-teal-500/15 text-teal-600 dark:text-teal-400',
        tooltip: 'Peso total de tu cuerpo sin contar la grasa: músculo, agua, huesos y órganos.'
      },
      {
        key: 'proteinas',
        label: 'Proteínas',
        value: p.proteinas,
        unit: 'kg',
        icon: 'fitness_center',
        iconClass: 'bg-teal-500/15 text-teal-600 dark:text-teal-400'
      },
      {
        key: 'agua_corporal',
        label: 'Agua corporal',
        value: p.agua_corporal,
        unit: 'L',
        icon: 'water_drop',
        iconClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
      },
      {
        key: 'minerales',
        label: 'Minerales',
        value: p.minerales,
        unit: 'kg',
        icon: 'auto_awesome',
        iconClass: 'bg-nutri-rose/10 text-nutri-rose'
      },
      {
        key: 'edad_metabolica',
        label: 'Edad metabólica',
        value: p.edad_metabolica,
        unit: 'años',
        icon: 'schedule',
        iconClass: 'bg-nutri-rose/10 text-nutri-rose',
        tooltip: 'Edad estimada según tu metabolismo basal comparada con el promedio de tu grupo.'
      }
    ];
  }

  get complementaryIndices(): MetricTooltipItem[] {
    const p = this.progress();
    return [
      {
        key: 'icc',
        label: 'ICC',
        value: p.icc,
        icon: 'straighten',
        iconClass: 'bg-nutri-rose/10 text-nutri-rose',
        tooltip: 'Índice Cintura-Cadera: evalúa la distribución de grasa abdominal y salud cardiometabólica.'
      },
      {
        key: 'pliegue_cutaneo',
        label: 'Pliegue cutáneo',
        value: p.pliegue_cutaneo,
        icon: 'straighten',
        iconClass: 'bg-orange-500/15 text-orange-600 dark:text-orange-400',
        tooltip: 'Medición del grosor de grasa subcutánea para estimar tu composición corporal.'
      },
      {
        key: 'presion_arterial',
        label: 'Presión arterial',
        value: p.presion_arterial,
        icon: 'favorite',
        iconClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
      },
      {
        key: 'pulso',
        label: 'Pulso',
        value: p.pulso,
        unit: p.pulso ? 'lpm' : undefined,
        icon: 'monitor_heart',
        iconClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
      }
    ];
  }
}
