import { Component, OnInit, input, signal, computed, output, ViewChild, inject, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonComponent } from '../../atoms/button/button';
import { IconComponent } from '../../atoms/icon/icon';
import { InputComponent } from '../../atoms/input/input';
import { BadgeComponent } from '../../atoms/badge/badge';
import { StatCardComponent } from '../../molecules/stat-card/stat-card';
import { DetailFieldComponent } from '../../molecules/detail-field/detail-field';
import { PatientService } from '../../../../services/patient';
import { AuthService } from '../../../../services/auth.service';
import { supabase } from '../../../../supabase';
import { environment } from '../../../../../environments/environment';
import { AnalyticsService } from '../../../../shared/services/analytics.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { ProgressAnalyticCardComponent } from '../progress-analytic-card/progress-analytic-card';
import { ProgressHistoryComponent } from '../progress-history/progress-history';
import { MenuCopilotModalComponent } from '../menu-copilot-modal/menu-copilot-modal';
import { PortalPlanOrganism } from '../portal-plan/portal-plan';
import { ShoppingListModalComponent } from '../../../../pages/portal-page/components/shopping-list-modal/shopping-list-modal';
import { ClinicalNote, ClinicalNoteCategory, ShoppingCategory } from '@shared/models/interfaces';
import { getChihuahuaNowISO, normalizeProgressRecord } from '../../../utils/date-utils';

@Component({
  selector: 'app-o-patient-detail',
  standalone: true,
  imports: [
    CommonModule, 
    FormsModule, 
    ButtonComponent, 
    IconComponent, 
    InputComponent, 
    BadgeComponent, 
    StatCardComponent, 
    DetailFieldComponent, 
    ProgressHistoryComponent,
    MenuCopilotModalComponent,
    PortalPlanOrganism,
    ShoppingListModalComponent
  ],
  templateUrl: './patient-detail.html',
  styleUrl: './patient-detail.scss'
})
export class PatientDetailComponent implements OnInit {
  patient = input<any | null>(null);
  activeTab = signal<number>(0);
  saving = signal<boolean>(false);
  showSuccess = signal<boolean>(false);
  isEditing = signal<boolean>(false);
  headerCollapsed = signal<boolean>(false);
  showCopilotModal = signal<boolean>(false);
  showAiMenuPreview = signal<boolean>(false);
  showShoppingPreview = signal<boolean>(false);
  loadingShoppingPreview = signal<boolean>(false);
  previewShoppingList = signal<ShoppingCategory[]>([]);
  hasGeneratedMenu = signal<boolean>(false);
  hasGeneratedShoppingList = signal<boolean>(false);

  activeMenuUrl = computed(() => {
    const p = this.patient();
    if (!p) return null;
    const primaryMenu = p.current_menus && p.current_menus.length > 0 ? p.current_menus[0] : null;
    return primaryMenu?.url || p.menu_url || null;
  });

  hasActiveMenu = computed(() => {
    const p = this.patient();
    if (!p) return false;
    const primaryMenu = p.current_menus && p.current_menus.length > 0 ? p.current_menus[0] : null;
    const effectiveUrl = primaryMenu?.url || p.menu_url;
    const effectiveCreatedAt = primaryMenu?.uploaded_at || p.menu_created_at;
    if (!effectiveUrl || !effectiveCreatedAt) return false;
    const createdAt = new Date(effectiveCreatedAt).getTime();
    const diffDays = (Date.now() - createdAt) / (1000 * 60 * 60 * 24);
    const limit = p.plan_duration_days != null ? Number(p.plan_duration_days) : environment.menuDurationDays;
    return diffDays <= limit;
  });
  saved = output<void>();
  closed = output<void>();
  
  fruitImages = [
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f34d/512.png', // Pineapple
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f34e/512.png', // Red Apple
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f34f/512.png', // Green Apple
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f349/512.png', // Watermelon
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f352/512.png', // Cherry
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f34b/512.png', // Lemon
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f96d/512.png', // Mango
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f351/512.png', // Peach
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f346/512.png', // Eggplant
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f33d/512.png', // Corn
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f95d/512.png', // Kiwi
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f954/512.png', // Potato
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f952/512.png', // Cucumber
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f96c/512.png', // Leafy Green
    'https://fonts.gstatic.com/s/e/notoemoji/latest/1f9c4/512.png', // Garlic
  ];
  
  randomFruit = signal(this.fruitImages[0]);

  // --- Clinical Notes Timeline Signals ---
  newNoteText = signal<string>('');
  newNoteCategory = signal<ClinicalNoteCategory>('general');
  isSavingNote = signal<boolean>(false);

  editingNoteId = signal<string | null>(null);
  editNoteText = signal<string>('');
  editNoteCategory = signal<ClinicalNoteCategory>('general');
  isUpdatingNote = signal<boolean>(false);
  copiedNoteId = signal<string | null>(null);

  localNotes = signal<ClinicalNote[]>([]);

  constructor(
    private patientService: PatientService,
    private authService: AuthService,
    private analytics: AnalyticsService
  ) {
    effect(() => {
      const url = this.activeMenuUrl();
      const active = this.hasActiveMenu();
      if (active && url) {
        this.refreshMenuCacheStatus(url);
      } else {
        this.hasGeneratedMenu.set(false);
        this.hasGeneratedShoppingList.set(false);
      }
    });

    effect(() => {
      const p = this.patient();
      if (p && p.notas) {
        const raw = (p.notas as string).trim();
        if (raw.startsWith('[')) {
          try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              this.localNotes.set(parsed.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()));
              return;
            }
          } catch (e) {
            console.warn('Failed to parse notes JSON:', e);
          }
        }
        if (raw) {
          this.localNotes.set([{
            id: 'legacy-note-1',
            text: raw,
            category: 'general',
            created_at: p.ultima_actualizacion || p.created_at || new Date().toISOString()
          }]);
          return;
        }
      }
      this.localNotes.set([]);
    }, { allowSignalWrites: true });
  }

  parsedNotesList = computed<ClinicalNote[]>(() => this.localNotes());

  // --- Pagination & Sorting Signals for Notes ---
  notesSortOrder = signal<'desc' | 'asc'>('desc');
  notesCurrentPage = signal<number>(1);
  notesPerPage = signal<number>(5);

  sortedNotesList = computed<ClinicalNote[]>(() => {
    const notes = [...this.localNotes()];
    const order = this.notesSortOrder();
    return notes.sort((a, b) => {
      const timeA = new Date(a.created_at || 0).getTime();
      const timeB = new Date(b.created_at || 0).getTime();
      return order === 'desc' ? timeB - timeA : timeA - timeB;
    });
  });

  notesTotalPages = computed<number>(() => {
    const total = this.sortedNotesList().length;
    const perPage = this.notesPerPage();
    return Math.max(1, Math.ceil(total / perPage));
  });

  paginatedNotesList = computed<ClinicalNote[]>(() => {
    const list = this.sortedNotesList();
    const page = this.notesCurrentPage();
    const perPage = this.notesPerPage();
    const start = (page - 1) * perPage;
    return list.slice(start, start + perPage);
  });

  toggleNotesSortOrder() {
    this.notesSortOrder.update(curr => curr === 'desc' ? 'asc' : 'desc');
    this.notesCurrentPage.set(1);
  }

  setNotesPage(page: number) {
    if (page >= 1 && page <= this.notesTotalPages()) {
      this.notesCurrentPage.set(page);
    }
  }

  changeNotesPerPage(perPage: number) {
    this.notesPerPage.set(perPage);
    this.notesCurrentPage.set(1);
  }

  recentNoteBadge = computed(() => {
    const notes = this.localNotes();
    if (notes.length === 0) return null;

    const latest = [...notes].sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())[0];
    const createdDate = new Date(latest.created_at);
    const now = new Date();
    const diffHours = (now.getTime() - createdDate.getTime()) / (1000 * 60 * 60);

    if (diffHours <= 48) {
      return {
        isRecent: true,
        text: this.getRelativeTime(latest.created_at),
        note: latest
      };
    }
    return null;
  });

  glucoseLogs = signal<any[]>([]);

  tabs = computed(() => [
    { label: 'Personal', icon: 'person' },
    { label: 'Antecedentes', icon: 'history_edu' },
    { label: 'Estilo de Vida', icon: 'self_improvement' },
    { label: 'Nutrición', icon: 'restaurant' },
    { label: 'Avances', icon: 'analytics' },
    { label: `Glucosa (${this.glucoseLogs().length})`, icon: 'vital_signs' },
    { label: `Notas (${this.parsedNotesList().length})`, icon: 'description' }
  ]);

  ngOnInit() {
    this.assignPersistentFruit();
    this.loadProgress();
    this.loadGlucoseLogs();
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      this.headerCollapsed.set(true);
    }
  }

  async loadGlucoseLogs() {
    const p = this.patient();
    if (!p?.email) return;
    try {
      const data = await this.patientService.getGlucoseLogs(p.email);
      this.glucoseLogs.set(data || []);
    } catch (err) {
      console.warn('[PatientDetail] Could not load glucose logs:', err);
    }
  }

  assignPersistentFruit() {
    const p = this.patient();
    const seed = p?.id || p?.nombre || 'default';
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = seed.charCodeAt(i) + ((hash << 5) - hash);
    }
    const index = Math.abs(hash) % this.fruitImages.length;
    this.randomFruit.set(this.fruitImages[index]);
  }
  @ViewChild(ProgressHistoryComponent) progressHistoryComp!: ProgressHistoryComponent;
  showMenuModal = signal<boolean>(false);
  toastService = inject(ToastService);
  highlightCopy = signal<boolean>(false);
  showDeleteProgressConfirm = signal<boolean>(false);
  progressRecordToDelete = signal<any | null>(null);

  
  // Progress signals
  progressHistory = signal<any[]>([]);
  changedFields = signal<Record<string, boolean>>({});
  hasHistory = computed(() => this.progressHistory().length > 0);
  newProgress = signal<any>({ 
    weight: null, body_fat: null, muscle_mass: null, 
    agua_corporal: null, proteinas: null, minerales: null, masa_grasa: null, 
    masa_magra: null, imc: null,
    brazo_der_grasa: null, brazo_der_musculo: null, brazo_der_cm: null,
    brazo_izq_grasa: null, brazo_izq_musculo: null, brazo_izq_cm: null,
    tronco_grasa: null, tronco_musculo: null,
    pierna_der_grasa: null, pierna_der_musculo: null, pierna_der_cm: null,
    pierna_izq_grasa: null, pierna_izq_musculo: null, pierna_izq_cm: null,
    icc: null, gv: null, abdomen: null, cintura: null, cadera: null,
    edad_metabolica: null, presion_arterial: '', pulso: null, pliegue_cutaneo: null,
    notes: '',
    numero_cita: null
  });
  addingProgress = signal<boolean>(false);
  isUploadingMenu = signal<boolean>(false);
  lastGeneratedUrl = signal<string | null>(null);
  menuFilesToUpload = signal<Array<{ id: string; file: File | null; name: string }>>([
    { id: 'initial-slot', file: null, name: 'Menú Principal' }
  ]);
  copied = signal<boolean>(false);
  originalEmail = '';
  showLinkCitaConfirm = signal<boolean>(false);
  originalPlanCitas: number | null = null;



  currentGoal = computed(() => this.patient()?.meta_objetivo || null);

  progressPercentage = computed(() => {
    const p = this.patient();
    const history = this.progressHistory();
    const goal = this.currentGoal();
    if (!p || !goal || history.length === 0) return 0;

    const currentRecord = history[0];
    const initialRecord = history[history.length - 1];

    let start = 0;
    let current = 0;
    let target = 0;

    switch (goal) {
      case 'bajar_peso':
        start = Number(p.peso_habitual || initialRecord.weight || 0);
        current = Number(currentRecord.weight || 0);
        target = Number(p.peso_meta || 0);
        break;
      case 'bajar_grasa':
        start = Number(initialRecord.body_fat || 0);
        current = Number(currentRecord.body_fat || 0);
        target = Number(p.grasa_meta || 0);
        break;
      case 'subir_musculo':
        // Muscle Gain: start is the oldest record that HAS muscle_mass. If none, using 0 is risky for progress %.
        // Let's assume the first recorded muscle mass is the 'start'.
        const firstRecordWithMuscle = [...history].reverse().find(r => r.muscle_mass);
        start = firstRecordWithMuscle ? Number(firstRecordWithMuscle.muscle_mass) : Number(currentRecord.muscle_mass || 0);
        current = Number(currentRecord.muscle_mass || 0);
        target = Number(p.musculo_meta || 0);
        break;
    }

    if (target === 0 || start === target) return 0;
    
    let progress = 0;
    if (goal === 'subir_musculo') {
      // For muscle gain, increase is the goal.
      // (amount gained) / (total gain needed)
      const gainNeeded = target - start;
      if (gainNeeded <= 0) return current >= target ? 100 : 0;
      progress = ((current - start) / gainNeeded) * 100;
    } else {
      // For losing weight/fat, decrease is the goal.
      // (amount lost) / (total loss needed)
      const lossNeeded = start - target;
      if (lossNeeded <= 0) return current <= target ? 100 : 0;
      progress = ((start - current) / lossNeeded) * 100;
    }

    return Math.max(0, Math.min(100, Math.round(progress)));
  });

  milestones = computed(() => {
    const p = this.progressPercentage();
    return [
      { label: '25%', achieved: p >= 25 },
      { label: '50%', achieved: p >= 50 },
      { label: '75%', achieved: p >= 75 },
      { label: '100%', achieved: p >= 100 }
    ];
  });

  onDeleteProgressRequested(record: any) {
    this.progressRecordToDelete.set(record);
    this.showDeleteProgressConfirm.set(true);
  }

  cancelDeleteProgress() {
    this.showDeleteProgressConfirm.set(false);
    this.progressRecordToDelete.set(null);
  }

  async confirmDeleteProgress() {
    const record = this.progressRecordToDelete();
    if (!record) return;

    this.showDeleteProgressConfirm.set(false);
    this.progressRecordToDelete.set(null);

    try {
      this.saving.set(true);
      await this.patientService.deleteProgressEntry(record.id);
      
      this.analytics.logEvent('delete_progress_entry', {
        patient_email: this.patient()?.email,
        record_date: record.date
      });

      this.toastService.show('Registro de progreso eliminado con éxito', 'success');
      
      // If we are currently viewing this record inside the history component, close it
      if (this.progressHistoryComp?.selectedRecordForDetail()?.id === record.id) {
        this.progressHistoryComp.closeModal();
      }
      
      await this.loadProgress();
    } catch (err) {
      console.error('Error deleting progress entry:', err);
      this.toastService.show('Error al eliminar el registro', 'error');
    } finally {
      this.saving.set(false);
    }
  }

  async loadProgress() {
    const p = this.patient();
    if (p && p.email) {
      try {
        const rawHistory = await this.patientService.getPatientProgress(p.email);
        const history = (rawHistory || []).map(r => normalizeProgressRecord(r));
        this.progressHistory.set(history);
        this.initializeNewProgressFromLastRecord();
      } catch (err) {
        console.error('Error loading progress history', err);
      }
    }
  }

  initializeNewProgressFromLastRecord() {
    const history = this.progressHistory();
    if (history && history.length > 0) {
      const lastRecord = history[0];
      const prevData: any = {};
      const fields = [
        'weight', 'body_fat', 'muscle_mass', 
        'agua_corporal', 'proteinas', 'minerales', 'masa_grasa', 
        'masa_magra', 'imc',
        'brazo_der_grasa', 'brazo_der_musculo', 'brazo_der_cm',
        'brazo_izq_grasa', 'brazo_izq_musculo', 'brazo_izq_cm',
        'tronco_grasa', 'tronco_musculo',
        'pierna_der_grasa', 'pierna_der_musculo', 'pierna_der_cm',
        'pierna_izq_grasa', 'pierna_izq_musculo', 'pierna_izq_cm',
        'icc', 'gv', 'abdomen', 'cintura', 'cadera',
        'edad_metabolica', 'presion_arterial', 'pulso', 'pliegue_cutaneo'
      ];
      
      for (const field of fields) {
        const val = lastRecord[field];
        prevData[field] = (val !== undefined && val !== null) ? val : (field === 'presion_arterial' ? '' : null);
      }
      
      prevData.notes = '';
      this.newProgress.set(prevData);
      
      const flags: Record<string, boolean> = {};
      for (const field of fields) {
        flags[field] = false;
      }
      this.changedFields.set(flags);
    } else {
      this.resetNewProgress();
    }
  }

  resetNewProgress() {
    this.newProgress.set({ 
      weight: null, body_fat: null, muscle_mass: null,
      agua_corporal: null, proteinas: null, minerales: null, masa_grasa: null, 
      masa_magra: null, imc: null,
      brazo_der_grasa: null, brazo_der_musculo: null, brazo_der_cm: null,
      brazo_izq_grasa: null, brazo_izq_musculo: null, brazo_izq_cm: null,
      tronco_grasa: null, tronco_musculo: null,
      pierna_der_grasa: null, pierna_der_musculo: null, pierna_der_cm: null,
      pierna_izq_grasa: null, pierna_izq_musculo: null, pierna_izq_cm: null,
      icc: null, gv: null, abdomen: null, cintura: null, cadera: null,
      edad_metabolica: null, presion_arterial: '', pulso: null, pliegue_cutaneo: null,
      notes: '',
      numero_cita: null
    });
    this.changedFields.set({});
  }

  updateProgressField(key: string, value: any) {
    const current = this.newProgress();
    const updated = {
      ...current,
      [key]: value
    };
    this.newProgress.set(updated);
    
    const history = this.progressHistory();
    const lastRecord = history && history.length > 0 ? history[0] : null;
    const prevValue = lastRecord ? lastRecord[key] : null;
    
    const isDifferent = this.isFieldValueDifferent(prevValue, value);
    
    this.changedFields.update(flags => ({
      ...flags,
      [key]: isDifferent
    }));
  }

  private isFieldValueDifferent(prev: any, current: any): boolean {
    if (prev === current) return false;
    
    const normalizedPrev = (prev === null || prev === undefined || prev === '') ? null : String(prev).trim();
    const normalizedCurrent = (current === null || current === undefined || current === '') ? null : String(current).trim();
    
    if (normalizedPrev === normalizedCurrent) return false;
    
    if (normalizedPrev !== null && normalizedCurrent !== null) {
      const numPrev = Number(normalizedPrev);
      const numCurrent = Number(normalizedCurrent);
      if (!isNaN(numPrev) && !isNaN(numCurrent)) {
        return numPrev !== numCurrent;
      }
    }
    
    return true;
  }

  async addProgressRecord() {
    const p = this.patient();
    if (!p || !p.email) return;
    
    this.addingProgress.set(true);
    try {
      const progressData = { ...this.newProgress() };
      
      // Siempre asignar la fecha en la zona horaria de Chihuahua, Chihuahua México (UTC-6)
      if (!progressData.date) {
        progressData.date = getChihuahuaNowISO();
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(progressData.date)) {
        progressData.date = `${progressData.date}T12:00:00-06:00`;
      }
      
      // Manejo estricto de paquetes de citas:
      // Solo si hay paquete activo y aún no se ha concluido el total de citas del paquete
      if (p.plan_citas && Number(p.plan_citas) > 0) {
        const completed = Number(p.plan_citas_completadas || 0);
        const total = Number(p.plan_citas);
        
        if (completed < total) {
          const nextCita = completed + 1;
          progressData.numero_cita = nextCita;
          
          // Actualizar localmente y en el backend
          p.plan_citas_completadas = nextCita;
          await this.patientService.addPatientEntry({
            email: p.email,
            plan_citas_completadas: nextCita,
            action: "update"
          });
        } else {
          // El paquete ya concluyó (ej. 4 de 4): la consulta se guarda sin número de cita
          // ya que el nutriólogo decidirá después si renueva, cambia de paquete o deja sin paquete.
          progressData.numero_cita = null;
        }
      } else {
        progressData.numero_cita = null;
      }

      await this.patientService.addProgressEntry({
        patient_id: p.id,
        ...progressData
      });

      this.resetNewProgress();
      await this.loadProgress();
      
      this.saved.emit(); // Actualizar panel de expediente principal

      this.analytics.logEvent('add_progress_entry', {
        patient_email: p.email,
        weight: progressData.weight,
        body_fat: progressData.body_fat,
        muscle_mass: progressData.muscle_mass,
        appointment_number: progressData.numero_cita
      });

      this.toastService.show('Registro de progreso guardado con éxito', 'success');
    } catch (err: any) {
      console.error('Error adding progress entry', err);
      let errMsg = 'Error al agregar el registro de progreso';
      if (err && err.error && err.error.message) {
        if (Array.isArray(err.error.message)) {
          errMsg = err.error.message.join(', ');
        } else if (typeof err.error.message === 'string') {
          errMsg = err.error.message;
        }
      }
      this.toastService.show(errMsg, 'error', 5000);
    } finally {
      this.addingProgress.set(false);
    }
  }

  toNumber(val: any): number {
    return Number(val);
  }

  onPlanCitasChange(val: any) {
    const planValue = val ? Number(val) : null;
    const p = this.patient();
    if (p) {
      p.plan_citas = planValue;
      if (!planValue) {
        p.plan_citas_completadas = 0;
      }
    }
  }

  onPlanDurationChange(val: any) {
    const durationValue = val ? Number(val) : 7;
    const p = this.patient();
    if (p) {
      p.plan_duration_days = durationValue;
    }
  }

  getPlanDurationLabel(days: any): string {
    const d = days ? Number(days) : 7;
    if (d === 7) return '7 días (Semanal)';
    if (d === 15) return '15 días (Quincenal)';
    if (d === 21) return '21 días (Tres semanas)';
    if (d === 30) return '30 días (Mensual)';
    if (d >= 9999) return 'Acceso Ilimitado';
    return `${d} días`;
  }

  resetPaymentPlanProgress() {
    const p = this.patient();
    if (p) {
      p.plan_citas_completadas = 0;
      this.toastService.show('Contador de citas completadas reiniciado a 0', 'success');
    }
  }

  async incrementAppointmentProgress() {
    const p = this.patient();
    if (!p) return;

    const currentCompleted = p.plan_citas_completadas || 0;
    const totalPlan = p.plan_citas || 0;

    if (currentCompleted < totalPlan) {
      const nextCompleted = currentCompleted + 1;
      p.plan_citas_completadas = nextCompleted;

      const updatePayload = {
        ...p,
        originalEmail: p.email,
        action: 'update',
      };

      this.saving.set(true);
      await this.sendUpdate(updatePayload, false, `Cita ${nextCompleted} de ${totalPlan} registrada con éxito`);
    }
  }

  private originalPlanCitasCompletadas: number = 0;

  toggleEdit() {
    if (!this.isEditing()) {
      this.originalEmail = this.patient()?.email;
      this.originalPlanCitas = this.patient()?.plan_citas || null;
      this.originalPlanCitasCompletadas = this.patient()?.plan_citas_completadas || 0;
    }
    this.isEditing.update(val => !val);
  }

  saveChanges() {
    const currentPatient = this.patient();
    if (!currentPatient) return;

    // Check if package is active and was either newly activated, modified or reset to 0/renewed
    const isPackageConfigured = !!currentPatient.plan_citas;
    const isPackageResetOrNew = isPackageConfigured && (
      !this.originalPlanCitas ||
      this.originalPlanCitas !== currentPatient.plan_citas ||
      currentPatient.plan_citas_completadas === 0 ||
      (this.originalPlanCitasCompletadas >= (this.originalPlanCitas || 0))
    );

    const lastRecord = this.progressHistory()[0];
    
    let hasRecentConsultation = false;
    if (lastRecord) {
      const recordTime = new Date(lastRecord.created_at || lastRecord.date).getTime();
      const nowTime = Date.now();
      const diffHours = Math.abs(nowTime - recordTime) / (1000 * 60 * 60);
      
      // If consultation is within 48 hours (today or recent), consider it eligible to link as Cita 1
      if (diffHours <= 48) {
        hasRecentConsultation = true;
      }
    }

    if (isPackageResetOrNew && hasRecentConsultation && currentPatient.plan_citas_completadas !== 1) {
      this.showLinkCitaConfirm.set(true);
      return; // Wait for user decision
    }

    this.executeSave(false);
  }


  async executeSave(linkCita: boolean) {
    const currentPatient = this.patient();
    if (!currentPatient) return;

    this.saving.set(true);
    currentPatient.ultima_actualizacion = new Date().toISOString();

    const shouldLink = linkCita || (!!currentPatient.plan_citas && currentPatient.plan_citas_completadas === 1);

    if (shouldLink) {
      const lastRecord = this.progressHistory()[0];
      if (lastRecord) {
        try {
          await this.patientService.updateProgressEntry(lastRecord.id, { numero_cita: 1 });
          lastRecord.numero_cita = 1;
        } catch (err) {
          console.error('Error linking progress entry:', err);
        }
      }
      currentPatient.plan_citas_completadas = 1;
    }

    const updatePayload = {
      ...currentPatient,
      originalEmail: this.originalEmail,
      action: "update"
    };

    const msg = shouldLink 
      ? 'Datos del expediente actualizados y consulta vinculada como Cita 1'
      : 'Datos del paciente actualizados correctamente';

    await this.sendUpdate(updatePayload, true, msg);
    this.showLinkCitaConfirm.set(false);

    await this.loadProgress();
  }


  toggleDeactivation() {
    const currentPatient = this.patient();
    if (!currentPatient) return;
    
    currentPatient.ultima_actualizacion = new Date().toISOString();
    
    const updatePayload = {
      email: currentPatient.email,
      nombre: currentPatient.nombre,
      dado_de_baja: currentPatient.dado_de_baja,
      acceso_portal: currentPatient.dado_de_baja ? false : currentPatient.acceso_portal,
      ultima_actualizacion: currentPatient.ultima_actualizacion,
      action: "update"
    };

    if (currentPatient.dado_de_baja) {
      currentPatient.acceso_portal = false;
    }

    const msg = currentPatient.dado_de_baja 
      ? 'Paciente dado de baja correctamente' 
      : 'Paciente reactivado correctamente';

    this.sendUpdate(updatePayload, false, msg);
  }

  togglePortalAccess() {
    const currentPatient = this.patient();
    if (!currentPatient) return;
    
    currentPatient.ultima_actualizacion = new Date().toISOString();
    
    const updatePayload = {
      email: currentPatient.email,
      nombre: currentPatient.nombre,
      acceso_portal: currentPatient.acceso_portal,
      ultima_actualizacion: currentPatient.ultima_actualizacion,
      action: "update"
    };

    const msg = currentPatient.acceso_portal 
      ? 'Acceso al portal habilitado correctamente' 
      : 'Acceso al portal deshabilitado correctamente';

    this.sendUpdate(updatePayload, false, msg);
  }

  toggleShareConsent() {
    const currentPatient = this.patient();
    if (!currentPatient) return;

    const granted = !Boolean(currentPatient.autoriza_compartir_resultados);
    currentPatient.autoriza_compartir_resultados = granted;
    currentPatient.fecha_consentimiento_resultados = granted ? new Date().toISOString() : null;
    if (granted && !currentPatient.alcance_consentimiento_resultados) {
      currentPatient.alcance_consentimiento_resultados = 'iniciales';
    }
    currentPatient.ultima_actualizacion = new Date().toISOString();

    const updatePayload = {
      email: currentPatient.email,
      nombre: currentPatient.nombre,
      autoriza_compartir_resultados: currentPatient.autoriza_compartir_resultados,
      fecha_consentimiento_resultados: currentPatient.fecha_consentimiento_resultados,
      alcance_consentimiento_resultados: currentPatient.alcance_consentimiento_resultados,
      ultima_actualizacion: currentPatient.ultima_actualizacion,
      action: 'update',
    };

    const msg = granted
      ? 'Consentimiento para compartir resultados registrado'
      : 'Consentimiento para compartir resultados revocado';
    this.sendUpdate(updatePayload, false, msg);
  }

  updateShareConsentScope(scope: 'iniciales' | 'primer_nombre' | 'nombre_completo' | 'anonimo') {
    const currentPatient = this.patient();
    if (!currentPatient) return;

    currentPatient.alcance_consentimiento_resultados = scope;
    currentPatient.fecha_consentimiento_resultados = currentPatient.fecha_consentimiento_resultados || new Date().toISOString();
    currentPatient.ultima_actualizacion = new Date().toISOString();

    const updatePayload = {
      email: currentPatient.email,
      nombre: currentPatient.nombre,
      autoriza_compartir_resultados: true,
      fecha_consentimiento_resultados: currentPatient.fecha_consentimiento_resultados,
      alcance_consentimiento_resultados: scope,
      ultima_actualizacion: currentPatient.ultima_actualizacion,
      action: 'update',
    };

    this.sendUpdate(updatePayload, false, 'Alcance de consentimiento actualizado');
  }

  private async sendUpdate(payload: any, exitEditMode: boolean, successMessage: string = 'Cambios guardados correctamente') {
    try {
      await this.patientService.addPatientEntry(payload);
      this.saving.set(false);
      if (exitEditMode) this.isEditing.set(false);
      
      this.saved.emit();
      
      const isFileUpdate = payload.action === "update" && payload.current_menus;
      this.analytics.logEvent('update_patient_profile', {
        patient_email: payload.email,
        action: payload.action,
        is_file_update: !!isFileUpdate
      });

      this.toastService.show(successMessage, 'success', 5000);
      
    } catch (error) {
      console.error('Error in sendUpdate:', error);
      this.saving.set(false);
      this.isUploadingMenu.set(false);
      this.toastService.show('Error al procesar la solicitud', 'error', 5000);
    }
  }

  async refreshMenuCacheStatus(menuUrl?: string) {
    const url = menuUrl || this.activeMenuUrl();
    if (!url || !this.hasActiveMenu()) {
      this.hasGeneratedMenu.set(false);
      this.hasGeneratedShoppingList.set(false);
      return;
    }
    try {
      const status = await this.patientService.getMenuCacheStatus(url);
      this.hasGeneratedMenu.set(Boolean(status?.hasParsedMenu));
      this.hasGeneratedShoppingList.set(Boolean(status?.hasShoppingList));
    } catch {
      this.hasGeneratedMenu.set(false);
      this.hasGeneratedShoppingList.set(false);
    }
  }

  async openShoppingPreview(forceRefresh = false) {
    const url = this.activeMenuUrl();
    if (!url) return;
    this.showShoppingPreview.set(true);
    this.loadingShoppingPreview.set(true);
    try {
      const list = await this.patientService.getShoppingList(url, forceRefresh);
      this.previewShoppingList.set(Array.isArray(list) ? list : []);
    } catch (err) {
      console.error('Error loading shopping list preview:', err);
      this.toastService.show('No se pudo cargar la vista previa de la lista de compras.', 'error');
    } finally {
      this.loadingShoppingPreview.set(false);
    }
  }

  togglePreviewShoppingItem(category: string, item: any) {
    this.previewShoppingList.update(cats =>
      cats.map(c =>
        c.category === category
          ? { ...c, items: c.items.map(i => (i.name === item.name ? { ...i, checked: !i.checked } : i)) }
          : c
      )
    );
  }

  addMenuSlot() {
    if (this.menuFilesToUpload().length < 4) {
      this.menuFilesToUpload.update(files => [...files, { id: 'slot-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6), file: null, name: `Archivo ${files.length + 1}` }]);
    }
  }

  removeMenuSlot(index: number) {
    this.menuFilesToUpload.update(files => files.filter((_, i) => i !== index));
  }

  onFileSelected(event: Event, index: number) {
    const fileInput = event.target as HTMLInputElement;
    if (fileInput.files && fileInput.files.length > 0) {
      const file = fileInput.files[0];

      this.menuFilesToUpload.update(files => {
        const newFiles = [...files];
        newFiles[index].file = file;
        return newFiles;
      });
    }
  }

  async uploadMenus() {
    const filesToUpload = this.menuFilesToUpload().filter(m => m.file !== null);
    if (filesToUpload.length === 0) return;

    const p = this.patient();
    if (!p || !p.email) return;

    this.isUploadingMenu.set(true);
    try {
      // Limpiar menús anteriores solo si residen en Supabase Storage legado (R2 se gestiona en backend)
      const oldMenus = p.current_menus || [];
      if (oldMenus.length > 0) {
        const supabaseFilesToDelete = oldMenus
          .filter((m: any) => m?.url && m.url.includes('supabase.co'))
          .map((m: any) => m.url.substring(m.url.lastIndexOf('/') + 1))
          .filter(Boolean) as string[];

        if (supabaseFilesToDelete.length > 0) {
          await supabase.storage
            .from('patient_menus')
            .remove(supabaseFilesToDelete);
        }
      } else if (p.menu_url && p.menu_url.includes('supabase.co')) {
        try {
          const oldFileName = p.menu_url.substring(p.menu_url.lastIndexOf('/') + 1);
          await supabase.storage.from('patient_menus').remove([oldFileName]);
        } catch (e) {
          console.error('Failed to clean up legacy menu_url:', e);
        }
      }

      const uploadedMenus = [];

      for (let i = 0; i < filesToUpload.length; i++) {
        const item = filesToUpload[i];
        const fileName = `menu_${p.email}_${Date.now()}_${i}.pdf`;
        
        const formData = new FormData();
        formData.append('file', item.file!);
        formData.append('email', p.email);
        formData.append('fileName', fileName);

        const uploadResult = await this.patientService.uploadMenuPdf(formData);

        uploadedMenus.push({
          name: item.name,
          url: uploadResult.url,
          uploaded_at: new Date().toISOString()
        });
      }

      const updatePayload = {
        id: p.id,
        email: p.email,
        current_menus: uploadedMenus,
        // Legacy support
        menu_url: uploadedMenus[0].url,
        menu_created_at: uploadedMenus[0].uploaded_at,
        action: "update"
      };

      await this.patientService.addPatientEntry(updatePayload);
      
      // Update local state and notify parent list so status/table refreshes immediately
      p.current_menus = uploadedMenus;
      if (uploadedMenus.length > 0) {
        p.menu_url = uploadedMenus[0].url;
        p.menu_created_at = uploadedMenus[0].uploaded_at;
      }
      this.saved.emit();
      
      try {
        const apiUrl = `${environment.apiUrl}/notify-menu`;
        const token = this.authService.accessToken;
        
        await fetch(apiUrl, {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ 
            email: p.email, 
            nombre: p.nombre || 'Paciente',
            menus: uploadedMenus.map(m => ({ name: m.name, url: m.url }))
          })
        });
      } catch (e) {
        console.error('Error sending email notification', e);
      }
      
      this.toastService.show('Archivos subidos y paciente notificado correctamente', 'success', 5000);
      this.highlightCopy.set(true);

      this.analytics.logEvent('upload_patient_menus', {
        patient_email: p.email,
        menus_count: uploadedMenus.length
      });
      
      // Reset upload slots
      this.menuFilesToUpload.set([{ id: 'initial-slot', file: null, name: 'Menú Principal' }]);
    } catch (err) {
      console.error('Error uploading menus', err);
      this.toastService.show('Error al subir los archivos. Por favor intenta de nuevo.', 'error', 5000);
    } finally {
      this.isUploadingMenu.set(false);
    }
  }

  copyToClipboard() {
    const p = this.patient();
    const patientName = p?.nombre || 'Paciente';
    const menus = p?.current_menus || [];
    
    let message = `¡Hola ${patientName}!\n`;
    message += `El plan alimenticio ya se encuentra listo. 🥗🍎 Adjunto a este mensaje se envía el menú correspondiente. 🥑🍗 Si surge alguna duda o se necesita algo adicional, favor de escribir por este medio para darle seguimiento. 🥦🥛 ¡Excelente día!\n\n`;

    if (menus.length > 0) {
      if (menus.length === 1) {
        message += menus[0].url;
      } else {
        message += `Archivos disponibles:\n`;
        menus.forEach((m: any) => {
          message += `- ${m.name}: ${m.url}\n`;
        });
      }
    } else if (p?.menu_url) {
      message += p.menu_url;
    } else {
      return;
    }

    navigator.clipboard.writeText(message).then(() => {
      this.copied.set(true);
      this.highlightCopy.set(false); // Reset highlight when copied
      
      this.analytics.logEvent('copy_menu_message', {
        patient_email: p?.email
      });

      this.toastService.show('¡Mensaje de menús copiado al portapapeles!', 'success');
      setTimeout(() => {
        this.copied.set(false);
      }, 3000);
    }).catch(err => {
      console.error('Error copying text to clipboard', err);
      this.toastService.show('Error al copiar al portapapeles', 'error');
    });
  }

  // --- Clinical Notes Methods ---
  getCategoryMeta(category?: ClinicalNoteCategory) {
    switch (category) {
      case 'seguimiento':
        return { label: 'Seguimiento', icon: 'lightbulb', badgeClass: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20' };
      case 'dieta':
        return { label: 'Dieta / Plan', icon: 'restaurant', badgeClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' };
      case 'sintoma':
        return { label: 'Síntoma / Alergia', icon: 'warning', badgeClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20' };
      default:
        return { label: 'General', icon: 'push_pin', badgeClass: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20' };
    }
  }

  getRelativeTime(isoString: string): string {
    if (!isoString) return '';
    try {
      const d = new Date(isoString);
      const now = new Date();
      const diffMs = now.getTime() - d.getTime();
      const diffMins = Math.floor(diffMs / (1000 * 60));
      const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
      const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

      if (diffMins < 2) return 'Hace un momento';
      if (diffMins < 60) return `Hace ${diffMins} min`;
      if (diffHours < 24) return `Hace ${diffHours} h`;
      if (diffDays === 1) return 'Ayer';
      if (diffDays < 7) return `Hace ${diffDays} días`;

      return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch {
      return isoString;
    }
  }

  async addQuickNote() {
    const text = this.newNoteText().trim();
    if (!text) {
      this.toastService.show('Escribe el contenido de la nota antes de guardar', 'info');
      return;
    }

    const currentPatient = this.patient();
    if (!currentPatient) return;

    this.isSavingNote.set(true);

    const newNoteObj: ClinicalNote = {
      id: 'note_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      text: text,
      category: this.newNoteCategory(),
      created_at: new Date().toISOString()
    };

    const updatedNotesList = [newNoteObj, ...this.localNotes()];
    const serializedNotes = JSON.stringify(updatedNotesList);

    // Instantly update local reactive state
    this.localNotes.set(updatedNotesList);
    this.notesCurrentPage.set(1);
    currentPatient.notas = serializedNotes;
    currentPatient.ultima_actualizacion = newNoteObj.created_at;

    // Reset input fields immediately
    this.newNoteText.set('');
    this.newNoteCategory.set('general');

    const payload = {
      email: currentPatient.email,
      nombre: currentPatient.nombre,
      notas: serializedNotes,
      ultima_actualizacion: currentPatient.ultima_actualizacion,
      action: 'update'
    };

    try {
      await this.sendUpdate(payload, false, 'Nota agregada al expediente correctamente');
    } finally {
      this.isSavingNote.set(false);
    }
  }

  startEditQuickNote(note: ClinicalNote) {
    this.editingNoteId.set(note.id);
    this.editNoteText.set(note.text);
    this.editNoteCategory.set(note.category || 'general');
  }

  cancelEditQuickNote() {
    this.editingNoteId.set(null);
    this.editNoteText.set('');
    this.editNoteCategory.set('general');
  }

  async saveEditQuickNote(noteId: string) {
    const trimmedText = this.editNoteText().trim();
    if (!trimmedText) {
      this.toastService.show('La nota no puede estar vacía', 'info');
      return;
    }

    const currentPatient = this.patient();
    if (!currentPatient) return;

    this.isUpdatingNote.set(true);

    const updatedNotesList = this.localNotes().map(note =>
      note.id === noteId
        ? { ...note, text: trimmedText, category: this.editNoteCategory() }
        : note
    );
    const serializedNotes = JSON.stringify(updatedNotesList);

    this.localNotes.set(updatedNotesList);
    currentPatient.notas = serializedNotes;
    currentPatient.ultima_actualizacion = new Date().toISOString();

    const payload = {
      email: currentPatient.email,
      nombre: currentPatient.nombre,
      notas: serializedNotes,
      ultima_actualizacion: currentPatient.ultima_actualizacion,
      action: 'update'
    };

    try {
      await this.sendUpdate(payload, false, 'Nota actualizada correctamente');
      this.cancelEditQuickNote();
    } finally {
      this.isUpdatingNote.set(false);
    }
  }

  async copyQuickNote(note: ClinicalNote) {
    const textToCopy = note.text || '';
    if (!textToCopy) return;

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = textToCopy;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }

      this.copiedNoteId.set(note.id);
      this.toastService.show('Nota copiada al portapapeles', 'success');
      setTimeout(() => {
        if (this.copiedNoteId() === note.id) {
          this.copiedNoteId.set(null);
        }
      }, 2000);
    } catch {
      this.toastService.show('No se pudo copiar la nota', 'error');
    }
  }

  async deleteQuickNote(noteId: string) {
    if (this.editingNoteId() === noteId) {
      this.cancelEditQuickNote();
    }
    const currentPatient = this.patient();
    if (!currentPatient) return;

    const updatedNotesList = this.localNotes().filter(n => n.id !== noteId);
    const serializedNotes = JSON.stringify(updatedNotesList);

    // Instantly update local reactive state
    this.localNotes.set(updatedNotesList);
    currentPatient.notas = serializedNotes;
    currentPatient.ultima_actualizacion = new Date().toISOString();

    const payload = {
      email: currentPatient.email,
      nombre: currentPatient.nombre,
      notas: serializedNotes,
      ultima_actualizacion: currentPatient.ultima_actualizacion,
      action: 'update'
    };

    await this.sendUpdate(payload, false, 'Nota eliminada de la bitácora');
  }
}
