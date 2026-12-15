import { Component, OnInit, signal, computed, inject, ChangeDetectionStrategy, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PatientService } from '../../services/patient';
import { AuthService } from '../../services/auth.service';
import { Patient } from '../../models/patient.model';
import { ButtonComponent } from '../../shared/components/atoms/button/button';
import { SearchInputComponent } from '../../shared/components/molecules/search-input/search-input';
import { ThemeService } from '../../shared/services/theme.service';
import { PatientTableOrganism } from '../../shared/components/organisms/patient-table/patient-table';
import { PatientDetailComponent } from '../../shared/components/organisms/patient-detail/patient-detail';
import { DashboardHeaderComponent } from '../../shared/components/organisms/dashboard-header/dashboard-header';
import { MatIconModule } from '@angular/material/icon';
import { IconComponent } from '../../shared/components/atoms/icon/icon';
import { Router, RouterModule } from '@angular/router';
import { environment } from '../../../environments/environment';
import { APP_VERSION } from '../../version';
import { Title } from '@angular/platform-browser';
import { ToastService } from '../../shared/services/toast.service';

@Component({
  selector: 'app-patient-list-page',
  standalone: true,
  imports: [
    CommonModule, 
    FormsModule, 
    ButtonComponent, 
    PatientTableOrganism,
    PatientDetailComponent,
    DashboardHeaderComponent,
    RouterModule,
    IconComponent
  ],
  templateUrl: './patient-list.html',
  styleUrl: './patient-list.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PatientListPage implements OnInit {
  public authService = inject(AuthService);
  public themeService = inject(ThemeService);
  private patientService = inject(PatientService);
  private router = inject(Router);
  private titleService = inject(Title);
  private toastService = inject(ToastService);

  // Signals
  uniquePatients = signal<Patient[]>([]);
  searchTerm = signal<string>('');
  currentFilter = signal<'total' | 'activos' | 'pendientes' | 'baja'>('total');
  loading = signal<boolean>(true);
  displayDetail = signal<boolean>(false);
  selectedPatient = signal<Patient | null>(null);
  showDeleteConfirm = signal<boolean>(false);
  patientToDelete = signal<Patient | null>(null);
  showLogoutConfirmModal = signal<boolean>(false);

  // Pagination Signals (Desktop) & Progressive Loading (Mobile)
  currentPage = signal<number>(1);
  pageSize = signal<number>(10);
  mobileVisibleCount = signal<number>(25);

  // Computed
  filteredPatients = computed(() => {
    const term = this.searchTerm().toLowerCase();
    const filter = this.currentFilter();
    const patients = this.uniquePatients();
    
    let filtered = patients;
    
    if (filter === 'activos') {
      filtered = filtered.filter(p => !p.dado_de_baja && p.acceso_portal);
    } else if (filter === 'pendientes') {
      filtered = filtered.filter(p => !p.dado_de_baja && !p.acceso_portal);
    } else if (filter === 'baja') {
      filtered = filtered.filter(p => p.dado_de_baja);
    }

    if (!term) return filtered;
    
    return filtered.filter(p => 
      p.nombre.toLowerCase().includes(term) || 
      p.email.toLowerCase().includes(term) ||
      (p.telefono && p.telefono.includes(term))
    );
  });

  totalPages = computed(() => {
    return Math.ceil(this.filteredPatients().length / this.pageSize());
  });

  paginatedPatients = computed(() => {
    const start = (this.currentPage() - 1) * this.pageSize();
    return this.filteredPatients().slice(start, start + this.pageSize());
  });

  mobilePatients = computed(() => {
    return this.filteredPatients().slice(0, this.mobileVisibleCount());
  });

  hasMoreMobilePatients = computed(() => {
    return this.filteredPatients().length > this.mobileVisibleCount();
  });

  pageNumbers = computed(() => {
    const total = this.totalPages();
    const current = this.currentPage();
    const pages: (number | string)[] = [];

    if (total <= 7) {
      for (let i = 1; i <= total; i++) {
        pages.push(i);
      }
    } else {
      pages.push(1);

      if (current <= 4) {
        pages.push(2, 3, 4, 5);
        pages.push('...');
        pages.push(total);
      } else if (current >= total - 3) {
        pages.push('...');
        for (let i = total - 4; i <= total; i++) {
          if (i > 1) {
            pages.push(i);
          }
        }
      } else {
        pages.push('...');
        pages.push(current - 1, current, current + 1);
        pages.push('...');
        pages.push(total);
      }
    }
    return pages;
  });

  // Statistics Computed
  totalCount = computed(() => this.uniquePatients().length);
  activeCount = computed(() => this.uniquePatients().filter(p => !p.dado_de_baja && p.acceso_portal).length);
  pendingCount = computed(() => this.uniquePatients().filter(p => !p.dado_de_baja && !p.acceso_portal).length);
  bajaCount = computed(() => this.uniquePatients().filter(p => p.dado_de_baja).length);

  ngOnInit() {
    this.titleService.setTitle('Panel de Pacientes - Nutrilev');
    this.loadPatients();
  }

  @HostListener('window:keydown', ['$event'])
  handleKeyboardShortcut(event: KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      const input = document.querySelector('app-o-dashboard-header input') as HTMLInputElement | null;
      if (input) {
        input.focus();
        input.select();
      }
    }
  }

  async loadPatients(forceRefresh = false) {
    this.loading.set(true);
    try {
      const data = await this.patientService.getPatients(forceRefresh);
      this.processPatients(data);
    } catch (err) {
      console.error('Error loading patients', err);
      this.toastService.show('Error al conectar con el servidor clínico.', 'error');
    } finally {
      this.loading.set(false);
    }
  }

  navigateToAutomation() {
    this.router.navigate(['/menu-automation']);
  }

  navigateToAnalytics() {
    this.router.navigate(['/analytics']);
  }

  navigateToNotifications() {
    this.router.navigate(['/notifications']);
  }

  navigateToDishImages() {
    this.router.navigate(['/dish-images']);
  }

  private processPatients(data: Patient[]) {
    const grouped = data.reduce<Record<string, Patient>>((acc, curr) => {
      const key = curr.email || curr.nombre;
      
      const currFechaHoy = curr.fecha_hoy ? new Date(curr.fecha_hoy).getTime() : 0;
      const accFechaHoy = (acc[key]?.fecha_hoy) ? new Date(acc[key].fecha_hoy).getTime() : 0;

      if (!acc[key] || currFechaHoy > accFechaHoy) {
        acc[key] = { ...curr };
      }

      const currUltima = curr.ultima_actualizacion ? new Date(curr.ultima_actualizacion).getTime() : 0;
      const accUltima = (acc[key]?.ultima_actualizacion) ? new Date(acc[key].ultima_actualizacion).getTime() : 0;

      if (currUltima > accUltima) {
        acc[key].ultima_actualizacion = curr.ultima_actualizacion;
      }
      return acc;
    }, {});
    
    const sorted = Object.values(grouped).sort((a, b) => {
      const dateA = a.ultima_actualizacion ? new Date(a.ultima_actualizacion).getTime() : 0;
      const dateB = b.ultima_actualizacion ? new Date(b.ultima_actualizacion).getTime() : 0;
      return dateB - dateA;
    });
    
    this.uniquePatients.set(sorted);

    // Keep selectedPatient signal synchronized when detail drawer is open
    const currentSelected = this.selectedPatient();
    if (currentSelected) {
      const refreshed = sorted.find(
        p => (currentSelected.id && p.id === currentSelected.id) ||
             (currentSelected.email && p.email?.toLowerCase() === currentSelected.email.toLowerCase())
      );
      if (refreshed) {
        this.selectedPatient.set(refreshed);
      }
    }
  }

  onSearch() {
    this.currentPage.set(1);
    this.mobileVisibleCount.set(25);
  }

  setFilter(filter: 'total' | 'activos' | 'pendientes' | 'baja') {
    this.currentFilter.set(filter);
    this.currentPage.set(1);
    this.mobileVisibleCount.set(25);
  }

  loadMoreMobile() {
    this.mobileVisibleCount.update(count => count + 25);
  }

  goToPage(page: number | string) {
    const pageNum = Number(page);
    if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= this.totalPages()) {
      this.currentPage.set(pageNum);
    }
  }

  onPageSizeChange(size: number | string) {
    const parsed = Number(size);
    if (!isNaN(parsed) && parsed > 0) {
      this.pageSize.set(parsed);
      this.currentPage.set(1);
    }
  }

  showDetail(patient: Patient) {
    this.selectedPatient.set(patient);
    this.displayDetail.set(true);
  }



  openDeleteConfirm(patient: Patient) {
    this.patientToDelete.set(patient);
    this.showDeleteConfirm.set(true);
  }

  cancelDelete() {
    this.showDeleteConfirm.set(false);
    this.patientToDelete.set(null);
  }

  async confirmDelete() {
    const patient = this.patientToDelete();
    if (!patient) return;

    try {
      await this.patientService.deletePatient(patient.email, patient.nombre);
      if (this.selectedPatient()?.id === patient.id || this.selectedPatient()?.email === patient.email) {
        this.displayDetail.set(false);
        this.selectedPatient.set(null);
      }
      this.loadPatients();
      this.cancelDelete();
    } catch (err) {
      console.error('Error deleting patient', err);
      this.toastService.show('No se pudo eliminar al paciente en este momento.', 'error');
    }
  }

  // Quick edit modal signals
  showQuickObjetivoModal = signal<boolean>(false);
  showQuickPaqueteModal = signal<boolean>(false);
  quickEditPatient = signal<any | null>(null);

  toNumber(val: any): number {
    return val === null || val === undefined ? 0 : Number(val);
  }

  onEditObjetivo(patient: Patient) {
    this.quickEditPatient.set(JSON.parse(JSON.stringify(patient)));
    this.showQuickObjetivoModal.set(true);
  }

  onEditPaquete(patient: Patient) {
    this.quickEditPatient.set(JSON.parse(JSON.stringify(patient)));
    this.showQuickPaqueteModal.set(true);
  }

  closeQuickEdit() {
    this.showQuickObjetivoModal.set(false);
    this.showQuickPaqueteModal.set(false);
    this.quickEditPatient.set(null);
  }

  async saveQuickObjetivo() {
    const p = this.quickEditPatient();
    if (!p) return;

    this.loading.set(true);
    try {
      p.ultima_actualizacion = new Date().toISOString();
      const payload = {
        ...p,
        originalEmail: p.email,
        action: 'update'
      };
      await this.patientService.addPatientEntry(payload);
      this.toastService.show('Objetivo y metas del paciente actualizados', 'success');
      this.closeQuickEdit();
      await this.loadPatients(true);
    } catch (err) {
      console.error('Error saving quick goal', err);
      this.toastService.show('No se pudo guardar la meta del paciente.', 'error');
    } finally {
      this.loading.set(false);
    }
  }

  async saveQuickPaquete() {
    const p = this.quickEditPatient();
    if (!p) return;

    this.loading.set(true);
    try {
      p.ultima_actualizacion = new Date().toISOString();
      const payload = {
        ...p,
        originalEmail: p.email,
        action: 'update'
      };
      await this.patientService.addPatientEntry(payload);

      // Si se asignó 1 cita completada, sincronizar el registro más reciente para que tenga 'numero_cita: 1'
      if (p.plan_citas && p.plan_citas_completadas === 1) {
        try {
          const history = await this.patientService.getPatientProgress(p.email, true);
          if (history && history.length > 0) {
            const latest = history[0];
            if (latest && Number(latest.numero_cita) !== 1) {
              await this.patientService.updateProgressEntry(latest.id, { numero_cita: 1 });
            }
          }
        } catch (linkErr) {
          console.warn('Could not auto-link latest progress entry in quick modal:', linkErr);
        }
      }

      this.toastService.show('Plan de citas y pagos actualizado', 'success');
      this.closeQuickEdit();
      await this.loadPatients(true);
    } catch (err) {
      console.error('Error saving quick package', err);
      this.toastService.show('No se pudo guardar el plan de citas.', 'error');
    } finally {
      this.loading.set(false);
    }
  }

  quickIncrementAppointment() {
    const p = this.quickEditPatient();
    if (!p) return;
    const currentCompleted = p.plan_citas_completadas || 0;
    const totalPlan = p.plan_citas || 0;
    if (currentCompleted < totalPlan) {
      p.plan_citas_completadas = currentCompleted + 1;
    }
  }

  quickResetPaymentPlanProgress() {
    const p = this.quickEditPatient();
    if (p) {
      p.plan_citas_completadas = 0;
    }
  }

  openLogoutConfirm() {
    this.showLogoutConfirmModal.set(true);
  }

  closeLogoutConfirm() {
    this.showLogoutConfirmModal.set(false);
  }

  async confirmLogout() {
    this.showLogoutConfirmModal.set(false);
    await this.authService.logout();
  }

  scrollToTop() {
    if (window.innerWidth < 1024) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const tableContainer = document.querySelector('.scroll-premium');
    if (tableContainer) {
      tableContainer.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }
}
