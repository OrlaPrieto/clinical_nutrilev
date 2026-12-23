import { Component, input, signal, computed, effect, inject, OnInit, OnDestroy, HostListener, untracked, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PatientService } from '../../../../services/patient';
import { ToastService } from '../../../../shared/services/toast.service';
import { IconComponent } from '../../atoms/icon/icon';
import { ButtonComponent } from '../../atoms/button/button';
import { DishImageComponent } from '../../molecules/dish-image/dish-image';
import { DishImageService } from '../../../../shared/services/dish-image.service';
import { ThemeService } from '../../../../shared/services/theme.service';
import { Patient } from '@shared/models/interfaces';
import { AnalyticsService } from '../../../../shared/services/analytics.service';
import { SMAE_DATABASE, SmaeFood } from '../../../../shared/data/smae-db';

@Component({
  selector: 'app-o-portal-plan',
  standalone: true,
  imports: [CommonModule, IconComponent, ButtonComponent, DishImageComponent],
  templateUrl: './portal-plan.html',
  styleUrl: './portal-plan.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PortalPlanOrganism implements OnInit, OnDestroy {
  patient = input.required<Patient | null>();
  isPreview = input<boolean>(false);
  isVisible = input<boolean>(true);
  
  private progressInterval: any = null;
  private scrollTimer: any = null;
  
  private patientService = inject(PatientService);
  private toastService = inject(ToastService);
  public themeService = inject(ThemeService);
  private analytics = inject(AnalyticsService);
  private dishImageService = inject(DishImageService);

  parsedMenu = signal<any | null>(null);
  loading = signal<boolean>(false);
  error = signal<string | null>(null);
  
  activeSectionIdx = signal<number>(0);
  selectedMenuIdx = signal<number>(0);
  selectedIngredientForReplacement = signal<any | null>(null);
  showDayDropdown = signal<boolean>(false);
  showAiDisclaimer = signal<boolean>(false);
  menuProgress = signal<number>(0);
  menuLoadingMessage = signal<string>('Iniciando lectura de tu plan...');
  showMealImages = signal<boolean>(true);
  brokenImages = signal<Set<string>>(new Set());
  completedMeals = signal<Set<string>>(new Set());
  expandedMeals = signal<Set<string>>(new Set());
  manuallyCollapsedMeals = signal<Set<string>>(new Set());
  lightboxMeal = signal<{ src: string; title: string; time?: string; suggestedHour?: string } | null>(null);

  availableMenus = computed(() => {
    const p = this.patient();
    if (!p) return [];
    if (p.current_menus && p.current_menus.length > 0) {
      return p.current_menus.filter((m: any) => m?.url);
    }
    if (p.menu_url) {
      return [{ name: 'Menú Principal', url: p.menu_url, uploaded_at: p.menu_created_at }];
    }
    return [];
  });

  dayCompletionStats = computed(() => {
    const sec = this.activeSection;
    if (!sec || !sec.tiempos_comida || sec.tiempos_comida.length === 0) {
      return { completed: 0, total: 0, percent: 0 };
    }
    const doneSet = this.completedMeals();
    const total = sec.tiempos_comida.length;
    const completed = sec.tiempos_comida.filter((m: any) => doneSet.has(`${sec.nombre}::${m.tiempo}`)).length;
    const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { completed, total, percent };
  });

  nutritionTips: string[] = [
    '🥑 Tip Nutrilev: Las grasas saludables del aguacate ayudan a absorber mejor las vitaminas A, D, E y K.',
    '🤖 NutriIA: Clasificando alimentos y calculando equivalencias del SMAE...',
    '🥗 Tip Nutrilev: Mantenerte hidratado favorece el metabolismo y mejora la digestión.',
    '✨ NutriIA: Estructurando tus tiempos de comida y porciones recomendadas...',
    '🍳 Tip Nutrilev: Consumir suficiente proteína en el desayuno previene antojos vespertinos.',
    '🍏 Tip Nutrilev: Combinar frutas con frutos secos o yogur ayuda a mantener la glucosa estable.',
    '🚀 NutriIA: Finalizando detalles de tu menú digital personalizado...'
  ];

  currentTipIndex = signal<number>(0);
  currentNutritionTip = computed(() => this.nutritionTips[this.currentTipIndex()]);

  toggleDayDropdown() {
    this.showDayDropdown.update(v => !v);
  }

  selectSection(idx: number) {
    this.activeSectionIdx.set(idx);
    this.showDayDropdown.set(false);
    // Persist selected option for option-based menus (Menú 1, 2, 3...)
    if (!this.isDayBasedMenu()) {
      this.saveSelectedMenuOption(idx);
    }
    this.scheduleScrollToCurrentMeal(160);
  }

  @HostListener('document:keydown.escape')
  onEscapeKey() {
    if (this.lightboxMeal()) {
      this.closeImageLightbox();
    } else if (this.selectedIngredientForReplacement()) {
      this.closeReplacements();
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    const target = event.target as HTMLElement;
    if (!target.closest('.day-selector-container') && this.showDayDropdown()) {
      this.showDayDropdown.set(false);
    }
  }

  private touchStartX = 0;
  private touchStartY = 0;

  @HostListener('touchstart', ['$event'])
  onTouchStart(event: TouchEvent) {
    this.touchStartX = event.touches[0].clientX;
    this.touchStartY = event.touches[0].clientY;
  }

  @HostListener('touchend', ['$event'])
  onTouchEnd(event: TouchEvent) {
    const touchEndX = event.changedTouches[0].clientX;
    const touchEndY = event.changedTouches[0].clientY;
    
    const diffX = touchEndX - this.touchStartX;
    const diffY = touchEndY - this.touchStartY;
    
    // Only register if swipe is predominantly horizontal and exceeds 60px
    if (Math.abs(diffX) > 60 && Math.abs(diffY) < 40) {
      const menu = this.parsedMenu();
      if (!menu || !menu.secciones) return;
      
      const maxIndex = menu.secciones.length - 1;
      const currentIndex = this.activeSectionIdx();
      
      if (diffX < 0) {
        // Swipe left (Advance to next day)
        if (currentIndex < maxIndex) {
          this.selectSection(currentIndex + 1);
          this.triggerHapticFeedback();
        }
      } else {
        // Swipe right (Go back to previous day)
        if (currentIndex > 0) {
          this.selectSection(currentIndex - 1);
          this.triggerHapticFeedback();
        }
      }
    }
  }

  private triggerHapticFeedback() {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(15);
    }
  }

  ngOnInit() {
    this.loadPlan();
  }

  ngOnDestroy() {
    if (this.progressInterval) {
      clearInterval(this.progressInterval);
    }
    if (this.scrollTimer) {
      clearTimeout(this.scrollTimer);
    }
  }

  private isHistoryPushed = false;

  constructor() {
    // Reload menu if patient or menu_url changes
    effect(() => {
      const p = this.patient();
      if (p) {
        untracked(() => {
          this.loadPlan();
        });
      }
    }, { allowSignalWrites: true });

    // Re-trigger auto-scroll to the current meal whenever the kept-alive AI Menu tab becomes visible again
    effect(() => {
      const visible = this.isVisible();
      const hasMenu = this.parsedMenu() !== null;
      if (visible && hasMenu) {
        untracked(() => {
          this.scheduleScrollToCurrentMeal(140);
        });
      }
    });

    effect(() => {
      const open = this.selectedIngredientForReplacement() !== null;
      untracked(() => {
        if (open) {
          if (!this.isHistoryPushed) {
            window.history.pushState({ modalOpen: 'plan' }, '');
            this.isHistoryPushed = true;
          }
        } else {
          if (this.isHistoryPushed) {
            this.isHistoryPushed = false;
            if (window.history.state && window.history.state.modalOpen === 'plan') {
              window.history.back();
            }
          }
        }
      });
    }, { allowSignalWrites: true });
  }

  @HostListener('window:popstate', ['$event'])
  onPopState(event: PopStateEvent) {
    if (this.isHistoryPushed) {
      this.isHistoryPushed = false;
      this.selectedIngredientForReplacement.set(null);
    }
  }

  selectMenuFile(idx: number) {
    if (this.selectedMenuIdx() === idx) return;
    this.selectedMenuIdx.set(idx);
    this.activeSectionIdx.set(0);
    this.loadPlan(false);
  }

  getMealImageUrl(meal: any): string | null {
    const resolved = this.dishImageService.resolveImageUrl(meal?.platillo);
    if (!resolved || this.brokenImages().has(resolved)) {
      return null;
    }
    return resolved;
  }

  openImageLightbox(src: string, meal: any) {
    if (!src) return;
    this.lightboxMeal.set({
      src,
      title: meal?.platillo || '',
      time: meal?.tiempo || '',
      suggestedHour: meal?.hora_sugerida || ''
    });
  }

  closeImageLightbox() {
    this.lightboxMeal.set(null);
  }

  onImageError(url: string) {
    if (!url) return;
    this.brokenImages.update(set => {
      const next = new Set(set);
      next.add(url);
      return next;
    });
  }

  private getTodayMealKey(): string {
    const p = this.patient();
    const d = new Date();
    const dayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return `nutri_meals_done_${p?.email || 'guest'}_${dayStr}`;
  }

  private loadCompletedMeals() {
    try {
      const raw = localStorage.getItem(this.getTodayMealKey());
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          this.completedMeals.set(new Set(arr));
          return;
        }
      }
      this.completedMeals.set(new Set());
    } catch {
      this.completedMeals.set(new Set());
    }
  }

  private getSelectedOptionStorageKey(): string | null {
    const p = this.patient();
    const menus = this.availableMenus();
    const selectedMenu = menus[this.selectedMenuIdx()] || menus[0];
    const url = selectedMenu?.url || p?.menu_url || null;
    if (!url) return null;
    return `nutri_selected_menu_opt_${p?.email || 'guest'}_${url}`;
  }

  private saveSelectedMenuOption(idx: number) {
    try {
      const key = this.getSelectedOptionStorageKey();
      if (key) {
        localStorage.setItem(key, String(idx));
      }
    } catch {}
  }

  private loadSelectedMenuOption(maxLen: number): number | null {
    try {
      const key = this.getSelectedOptionStorageKey();
      if (!key) return null;
      const raw = localStorage.getItem(key);
      if (raw === null) return null;
      const parsed = Number(raw);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed < maxLen) {
        return parsed;
      }
    } catch {}
    return null;
  }

  isDayBasedMenu(): boolean {
    const menu = this.parsedMenu();
    if (!menu || !menu.secciones || menu.secciones.length === 0) return false;
    const days = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
    return menu.secciones.some((sec: any) => {
      const clean = (sec.nombre || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return days.some((d) => clean.includes(d));
    });
  }

  isViewingToday(): boolean {
    if (!this.isDayBasedMenu()) return true;
    const sec = this.activeSection;
    if (!sec?.nombre) return true;
    const daysMap = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
    const todayClean = daysMap[new Date().getDay()];
    const secClean = sec.nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return secClean.includes(todayClean);
  }

  getCurrentMealIndex(): number {
    if (!this.isViewingToday()) return -1;
    const meals: any[] = this.activeSection?.tiempos_comida || [];
    if (meals.length === 0) return -1;
    return meals.findIndex((m) => this.isCurrentMeal(m.tiempo));
  }

  /**
   * Returns true if this meal's scheduled time slot has already passed today
   * (only applies when viewing today's menu).
   */
  isMealPast(idx: number): boolean {
    if (!this.isViewingToday()) return false;
    const currentIdx = this.getCurrentMealIndex();
    if (currentIdx === -1) return false;
    return idx < currentIdx;
  }

  isMealPastUncompleted(secName: string, mealTiempo: string, idx: number): boolean {
    return this.isMealPast(idx) && !this.isMealCompleted(secName, mealTiempo);
  }

  isMealCompleted(secName: string, mealTiempo: string): boolean {
    return this.completedMeals().has(`${secName}::${mealTiempo}`);
  }

  /**
   * Returns true if this meal is the primary active meal to focus on right now:
   * only applies when viewing today; prefers the current time-of-day meal if uncompleted,
   * otherwise falls back to the first upcoming uncompleted meal.
   */
  isFocusedMeal(secName: string, mealTiempo: string, idx: number): boolean {
    if (!this.isViewingToday()) return false;
    if (this.isMealCompleted(secName, mealTiempo)) return false;
    const meals: any[] = this.activeSection?.tiempos_comida || [];
    const currentIdx = this.getCurrentMealIndex();
    if (currentIdx !== -1 && !this.isMealCompleted(secName, meals[currentIdx].tiempo)) {
      return idx === currentIdx;
    }
    const startSearch = currentIdx !== -1 ? currentIdx : 0;
    const nextUncompletedIdx = meals.findIndex(
      (m, i) => i >= startSearch && !this.isMealCompleted(secName, m.tiempo)
    );
    return nextUncompletedIdx !== -1 && idx === nextUncompletedIdx;
  }

  isMealExpanded(secName: string, mealTiempo: string, idx: number): boolean {
    if (this.isPreview()) return true;
    const key = `${secName}::${mealTiempo}`;
    if (this.manuallyCollapsedMeals().has(key)) return false;
    if (this.expandedMeals().has(key)) return true;
    // When viewing another day of the week, keep all meals open for easy planning
    if (!this.isViewingToday()) return true;
    // Collapse completed meals AND past meals (even if not marked completed)
    if (this.isMealCompleted(secName, mealTiempo)) return false;
    if (this.isMealPast(idx)) return false;
    // Keep current and upcoming meals expanded by default so full info is always visible
    return true;
  }

  toggleMealExpanded(secName: string, mealTiempo: string, idx: number) {
    if (this.isPreview()) return;
    const key = `${secName}::${mealTiempo}`;
    const currentlyOpen = this.isMealExpanded(secName, mealTiempo, idx);
    if (currentlyOpen) {
      this.expandedMeals.update((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      this.manuallyCollapsedMeals.update((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
    } else {
      this.manuallyCollapsedMeals.update((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      this.expandedMeals.update((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
    }
  }

  private scheduleScrollToCurrentMeal(delayMs: number = 350) {
    if (this.scrollTimer) {
      clearTimeout(this.scrollTimer);
    }
    this.scrollTimer = setTimeout(() => {
      this.scrollTimer = null;
      requestAnimationFrame(() => {
        this.scrollToCurrentMeal();
      });
    }, delayMs);
  }

  private scrollToMealCard(idx: number) {
    if (!this.isVisible()) return;
    const el = document.getElementById(`meal-card-${idx}`);
    if (!el || el.offsetParent === null) return;

    // Compute the exact resting bottom edge of the sticky selector bar once pinned
    const stickyBar = document.querySelector('.day-selector-container') as HTMLElement | null;
    let stickyBottom = 180;
    if (stickyBar) {
      const barStyle = window.getComputedStyle(stickyBar);
      const parsedTop = parseFloat(barStyle.top);
      stickyBottom = Number.isFinite(parsedTop) && parsedTop >= 0
        ? parsedTop + stickyBar.offsetHeight
        : stickyBar.getBoundingClientRect().bottom;
    }

    const desiredTop = stickyBottom + 12;
    const rect = el.getBoundingClientRect();
    const delta = rect.top - desiredTop;

    // Scroll the nearest scrollable ancestor (or window) using absolute target position
    let scrollParent: HTMLElement | null = el.parentElement;
    while (scrollParent && scrollParent !== document.body && scrollParent !== document.documentElement) {
      const style = window.getComputedStyle(scrollParent);
      if (/(auto|scroll)/.test(style.overflowY) && scrollParent.scrollHeight > scrollParent.clientHeight) {
        const targetScrollTop = Math.max(0, scrollParent.scrollTop + delta);
        scrollParent.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
        return;
      }
      scrollParent = scrollParent.parentElement;
    }
    const targetY = Math.max(0, window.scrollY + delta);
    window.scrollTo({ top: targetY, behavior: 'smooth' });
  }

  jumpToMeal(idx: number) {
    const sec = this.activeSection;
    const meal = sec?.tiempos_comida?.[idx];
    if (!sec || !meal) return;
    const key = `${sec.nombre}::${meal.tiempo}`;
    this.manuallyCollapsedMeals.update((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    this.expandedMeals.update((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    this.triggerHapticFeedback();
    setTimeout(() => {
      this.scrollToMealCard(idx);
    }, 80);
  }

  getShortMealLabel(tiempo: string = ''): string {
    const clean = (tiempo || '').trim();
    if (!clean) return 'Comida';
    return clean.length > 14 ? clean.slice(0, 13) + '…' : clean;
  }

  toggleMealCompleted(secName: string, mealTiempo: string, event: Event, idx?: number) {
    event.stopPropagation();
    const key = `${secName}::${mealTiempo}`;
    const willBeCompleted = !this.completedMeals().has(key);

    this.completedMeals.update(prev => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      try {
        localStorage.setItem(this.getTodayMealKey(), JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });

    if (willBeCompleted) {
      // Auto-collapse completed meal and smoothly advance focus to the next uncompleted meal
      this.expandedMeals.update((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      this.manuallyCollapsedMeals.update((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      const meals: any[] = this.activeSection?.tiempos_comida || [];
      const nextIdx = meals.findIndex(
        (m, i) => (idx === undefined || i > idx) && !this.isMealCompleted(secName, m.tiempo)
      );
      if (nextIdx !== -1) {
        const nextKey = `${secName}::${meals[nextIdx].tiempo}`;
        this.manuallyCollapsedMeals.update((prev) => {
          const next = new Set(prev);
          next.delete(nextKey);
          return next;
        });
        setTimeout(() => {
          this.scrollToMealCard(nextIdx);
        }, 180);
      }
    } else {
      // Re-open when unmarked so user sees it immediately
      this.manuallyCollapsedMeals.update((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      this.expandedMeals.update((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
    }

    this.triggerHapticFeedback();
  }

  async loadPlan(forceRefresh: boolean = false) {
    if (this.loading()) return;

    if (this.progressInterval) {
      clearInterval(this.progressInterval);
    }

    const p = this.patient();
    this.loadCompletedMeals();
    const menus = this.availableMenus();
    const selectedMenu = menus[this.selectedMenuIdx()] || menus[0];
    const url = selectedMenu?.url || p?.menu_url || null;
    
    if (!url) {
      this.parsedMenu.set(null);
      return;
    }

    const cacheKey = `parsed_menu_${p?.email}_${url}`;
    
    if (forceRefresh) {
      try {
        localStorage.removeItem(cacheKey);
      } catch (e) {
        console.error('Error clearing menu cache:', e);
      }
    } else {
      // Try loading from local PWA cache (only if parser_version 2.1 matches)
      try {
        const cached = localStorage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed?.parser_version === '2.1') {
            this.parsedMenu.set(parsed);
            this.autoSelectDaySection();
            this.scheduleScrollToCurrentMeal(380);
            return;
          }
        }
      } catch (e) {
        console.error('Error reading menu cache:', e);
      }
    }

    this.loading.set(true);
    this.error.set(null);
    this.menuProgress.set(0);
    this.menuLoadingMessage.set('Iniciando lectura de tu plan...');

    let currentProgress = 0;
    let tipTimerCounter = 0;
    this.currentTipIndex.set(0);

    const updateProgressMessage = (pct: number) => {
      if (pct < 25) {
        this.menuLoadingMessage.set('Descargando plan clínico del nutriólogo...');
      } else if (pct < 50) {
        this.menuLoadingMessage.set('Segmentando días y opciones de menú con IA...');
      } else if (pct < 75) {
        this.menuLoadingMessage.set('Digitalizando comidas, colaciones y bebidas en paralelo...');
      } else if (pct < 90) {
        this.menuLoadingMessage.set('Calculando equivalencias SMAE e ingredientes...');
      } else {
        this.menuLoadingMessage.set('Asignando fotografías culinarias y recomendaciones...');
      }
    };

    this.progressInterval = setInterval(() => {
      if (currentProgress < 75) {
        currentProgress += 6.5;
      } else if (currentProgress < 92) {
        currentProgress += 3.2;
      } else if (currentProgress < 99) {
        currentProgress += (99.2 - currentProgress) * 0.15;
      }

      const rounded = Math.min(99, Math.floor(currentProgress));
      this.menuProgress.set(rounded);
      updateProgressMessage(rounded);

      tipTimerCounter++;
      if (tipTimerCounter % 8 === 0) {
        this.currentTipIndex.update(idx => (idx + 1) % this.nutritionTips.length);
      }
    }, 250);

    try {
      const data = await this.patientService.getParsedMenu(url, forceRefresh);
      
      clearInterval(this.progressInterval);
      this.menuProgress.set(100);
      this.menuLoadingMessage.set('¡Menú digitalizado con éxito!');

      // Analytics
      this.analytics.logEvent('generate_ai_menu', {
        patient_email: this.patient()?.email,
        patient_name: this.patient()?.nombre
      });
      
      // Wait briefly for completion transition
      await new Promise(resolve => setTimeout(resolve, 400));

      if (data && !data.error) {
        this.parsedMenu.set(data);
        
        // Save to local cache
        try {
          // Clean up any older cached menu for this patient (reverse loop to avoid skipping indices)
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const key = localStorage.key(i);
            if (key && key.startsWith(`parsed_menu_${p?.email}_`) && key !== cacheKey) {
              localStorage.removeItem(key);
            }
          }
          localStorage.setItem(cacheKey, JSON.stringify(data));
        } catch (cacheErr) {
          console.error('Failed to write menu cache:', cacheErr);
        }

        this.autoSelectDaySection();
        this.scheduleScrollToCurrentMeal(420);
      } else {
        this.error.set('No se pudo extraer la información del menú digital.');
      }
    } catch (err: any) {
      clearInterval(this.progressInterval);
      console.error('Error loading digital plan:', err);
      let msg = 'Error al conectar con el servidor para digitalizar tu menú.';
      if (err && err.error && err.error.message) {
        msg = err.error.message;
      }
      this.error.set(msg);
    } finally {
      this.loading.set(false);
    }
  }

  get activeSection() {
    const menu = this.parsedMenu();
    if (!menu || !menu.secciones) return null;
    const idx = this.activeSectionIdx();
    return menu.secciones[idx] || menu.secciones[0] || null;
  }

  setActiveSection(idx: number) {
    this.activeSectionIdx.set(idx);
  }

  openReplacements(ingredient: any, event: Event) {
    event.stopPropagation();
    if (!this.canReplace(ingredient)) return;
    
    // Generar sustitutos racionales, contextuales y equilibrados usando SMAE
    const reps = this.generateSmaeReplacements(ingredient);
    if (!reps || reps.length === 0) return;
    
    const enriched = {
      ...ingredient,
      nombre: this.formatIngredientName(ingredient.nombre),
      reemplazos: reps
    };
    
    this.selectedIngredientForReplacement.set(enriched);
  }

  formatIngredientName(name?: string | null): string {
    if (!name) return '';
    const trimmed = name.trim();
    if (!trimmed) return '';
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  }

  parseReplacementOption(raw: string): {
    emoji: string;
    name: string;
    amount: string;
    whole: string;
    fraction: string;
    unit: string;
    note: string;
  } {
    const trimmed = (raw || '').trim();
    if (!trimmed) {
      return { emoji: '', name: '', amount: '', whole: '', fraction: '', unit: '', note: '' };
    }

    // Extract optional leading emoji cluster (e.g. "🌾 ", "🍚 ", "🥔 ")
    const emojiMatch = trimmed.match(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s+(.*)$/u);
    const emoji = emojiMatch ? emojiMatch[1] : '';
    const rest = (emojiMatch ? emojiMatch[2] : trimmed).trim();

    const colonIdx = rest.indexOf(':');
    if (colonIdx === -1) {
      return { emoji, name: rest, amount: '', whole: '', fraction: '', unit: '', note: '' };
    }

    const name = rest.slice(0, colonIdx).trim();
    const amount = rest.slice(colonIdx + 1).trim();

    // Extract optional parenthetical note like "(25g)" or "(120 g)"
    let note = '';
    let coreAmount = amount;
    const parenMatch = amount.match(/\(([^)]+)\)\s*$/);
    if (parenMatch) {
      note = parenMatch[1].trim();
      coreAmount = amount.slice(0, parenMatch.index).trim();
    }

    const fractionMap: Record<string, string> = {
      '1/2': '½',
      '1/3': '⅓',
      '2/3': '⅔',
      '1/4': '¼',
      '3/4': '¾',
      '1/5': '⅕',
      '2/5': '⅖',
      '3/5': '⅗',
      '4/5': '⅘',
      '1/6': '⅙',
      '5/6': '⅚',
      '1/8': '⅛',
      '3/8': '⅜',
      '5/8': '⅝',
      '7/8': '⅞',
    };
    const toTypographicFraction = (f: string) => fractionMap[f] || f;

    let whole = '';
    let fraction = '';
    let unit = coreAmount;

    // 1. Mixed number: e.g. "1 1/3 cucharadas"
    const mixedMatch = coreAmount.match(/^(\d+)\s+(\d+\/\d+)\s*(.*)$/);
    if (mixedMatch) {
      whole = mixedMatch[1];
      fraction = toTypographicFraction(mixedMatch[2]);
      unit = mixedMatch[3].trim();
    } else {
      // 2. Pure fraction: e.g. "1/4 pieza"
      const fracMatch = coreAmount.match(/^(\d+\/\d+)\s*(.*)$/);
      if (fracMatch) {
        fraction = toTypographicFraction(fracMatch[1]);
        unit = fracMatch[2].trim();
      } else {
        // 3. Whole or decimal number: e.g. "0.1 tza", "30 g"
        const numMatch = coreAmount.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
        if (numMatch) {
          whole = numMatch[1];
          unit = numMatch[2].trim();
        }
      }
    }

    return { emoji, name, amount, whole, fraction, unit, note };
  }

  canReplace(ing: any): boolean {
    if (!ing) return false;

    const clean = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const cleanName = clean(ing.nombre);
    const cleanQty = clean(ing.cantidad);
    const cleanGroup = clean(ing.grupo);

    // 1. Never replace water or hydration liquids
    const waterRegex = /(^|[^a-záéíóúñ])(agua|hielo)([^a-záéíóúñ]|$)/i;
    if (waterRegex.test(cleanName)) {
      return false;
    }

    // 2. Never replace calorie-free seasonings, spices or artificial sweeteners
    const freeNonFoodRegex = /(^|[^a-záéíóúñ])(sal|pimienta|canela|oregano|comino|laurel|tomillo|clavo|stevia|splenda|edulcorante|canderel|monk\s*fruit|fruto\s*del\s*monje)([^a-záéíóúñ]|$)/i;
    if (freeNonFoodRegex.test(cleanName)) {
      return false;
    }

    // 3. Never replace unmetered/free indications (e.g. "beber", "al gusto", "a libre demanda", "opcional")
    const freeQtyRegex = /^(beber|al\s*gusto|libre|a\s*libre\s*demanda|ilimitado|abundante|opcional)$/i;
    if (freeQtyRegex.test(cleanQty) && !cleanGroup.includes('aoa') && !cleanGroup.includes('cereal') && !cleanGroup.includes('fruta')) {
      return false;
    }

    // 4. Energy free category
    if (cleanGroup.includes('libre')) {
      return false;
    }

    if (ing.reemplazos && ing.reemplazos.length > 0) return true;
    if (ing.grupo) return true;
    return !!this.findMatchingFood(ing.nombre || '');
  }

  private readonly STOPWORDS = new Set([
    'de', 'la', 'el', 'los', 'las', 'en', 'un', 'una', 'con', 'sin', 'al', 'del',
    'para', 'por', 'sobre', 'bajo', 'baja', 'bajos', 'bajas', 'grasa', 'grasas',
    'cocido', 'cocida', 'cocidos', 'cocidas', 'crudo', 'cruda', 'crudos', 'crudas',
    'fresco', 'fresca', 'frescos', 'frescas', 'natural', 'naturales', 'picado',
    'picada', 'picados', 'picadas', 'rebanado', 'rebanada', 'rebanados', 'rebanadas',
    'deshebrado', 'deshebrada', 'asado', 'asada', 'asados', 'asadas', 'al vapor',
    'comercial', 'pasteurizado', 'pasteurizada', 'ligero', 'ligera', 'light',
    'entero', 'entera', 'descremado', 'descremada', 'magro', 'magra', 'chico',
    'chica', 'chicos', 'chicas', 'mediano', 'mediana', 'medianos', 'medianas',
    'grande', 'grandes', 'calidad', 'pieza', 'piezas', 'pza', 'pzas', 'taza',
    'tazas', 'cda', 'cdas', 'cucharada', 'cucharadas', 'cdita', 'cditas', '00'
  ]);

  private findMatchingFood(name: string): SmaeFood | null {
    if (!name) return null;
    const clean = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const stem = (w: string) => {
      let s = clean(w);
      if (s.endsWith('ces')) s = s.slice(0, -3) + 'z';
      else if (s.endsWith('es')) s = s.slice(0, -2);
      else if (s.endsWith('s') && !s.endsWith('is')) s = s.slice(0, -1);
      return s;
    };

    const target = clean(name);
    const rawWords = target.split(/\s+/).map(stem).filter(w => w.length >= 3);
    const meaningfulWords = rawWords.filter(w => !this.STOPWORDS.has(w));
    const targetWords = meaningfulWords.length > 0 ? meaningfulWords : rawWords;

    // 1. Direct contains check
    const directMatches = SMAE_DATABASE.filter(f => {
      const fName = clean(f.name);
      return target.includes(fName) || fName.includes(target);
    });
    if (directMatches.length > 0) {
      return directMatches.sort((a, b) => {
        const diffA = Math.abs(clean(a.name).length - target.length);
        const diffB = Math.abs(clean(b.name).length - target.length);
        return diffA - diffB;
      })[0];
    }

    // 2. Score by meaningful words and tags
    const scored = SMAE_DATABASE.map(f => {
      const fWords = clean(f.name).split(/\s+/).map(stem).filter(w => w.length >= 3 && !this.STOPWORDS.has(w));
      let score = 0;
      for (const tw of targetWords) {
        if (fWords.some(fw => fw === tw || fw.startsWith(tw) || tw.startsWith(fw))) {
          score += tw.length * 2;
        }
        if (f.tags && f.tags.some(t => clean(t).includes(tw) || tw.includes(clean(t)))) {
          score += tw.length;
        }
      }
      return { food: f, score };
    }).filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score);

    return scored.length > 0 ? scored[0].food : null;
  }

  private inferCategoryAndSubcategory(ingredient: any): { category: string; subCategory: string; matchedFood: SmaeFood | null } {
    const rawName = (ingredient.nombre || '').toLowerCase();
    const rawGroup = (ingredient.grupo || '').toLowerCase();
    const clean = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

    const cleanName = clean(rawName);
    const cleanGroup = clean(rawGroup);
    const text = `${cleanName} ${cleanGroup}`;

    const hasWord = (...words: string[]): boolean => {
      return words.some(w => {
        const escaped = clean(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`(^|[^a-záéíóúñ])${escaped}([^a-záéíóúñ]|$)`, 'i');
        return regex.test(text);
      });
    };

    // 1. Check if direct match in SMAE_DATABASE exists
    const matchedFood = this.findMatchingFood(rawName);

    // If matchedFood is a direct match with high confidence, trust its category!
    if (matchedFood) {
      const isDirectMatch = clean(matchedFood.name).includes(cleanName) || cleanName.includes(clean(matchedFood.name));
      if (isDirectMatch) {
        return {
          category: matchedFood.category,
          subCategory: matchedFood.subCategory || '',
          matchedFood
        };
      }
    }

    // 2. High-priority explicit GROUP mapping (if supplied by backend/menu schema)
    if (cleanGroup.includes('fruta') || cleanGroup === 'fru') {
      return {
        category: 'Frutas',
        subCategory: 'frutas',
        matchedFood: matchedFood?.category === 'Frutas' ? matchedFood : (SMAE_DATABASE.find(f => f.category === 'Frutas') || null)
      };
    }
    if (cleanGroup.includes('verdura') || cleanGroup === 'ver') {
      const isCooked = hasWord('cocida', 'cocido', 'asado', 'asada', 'vapor', 'sopa', 'caldo');
      const sub = isCooked ? 'cocidas_guisados' : 'ensalada_fresca';
      return {
        category: 'Verduras',
        subCategory: sub,
        matchedFood: matchedFood?.category === 'Verduras' ? matchedFood : (SMAE_DATABASE.find(f => f.subCategory === sub) || null)
      };
    }
    if (cleanGroup.includes('legum') || cleanGroup === 'leg') {
      return {
        category: 'Leguminosas',
        subCategory: 'leguminosas',
        matchedFood: matchedFood?.category === 'Leguminosas' ? matchedFood : (SMAE_DATABASE.find(f => f.category === 'Leguminosas') || null)
      };
    }

    // 3. FRUITS (Explicit fruit names - checked BEFORE meats so 'fresas' or 'fruta fresca' never get matched as meat!)
    if (
      hasWord(
        'fruta', 'frutas', 'fresa', 'fresas', 'manzana', 'manzanas', 'platano', 'platanos',
        'papaya', 'melon', 'sandia', 'mora', 'moras', 'blueberry', 'blueberries', 'zarzamora',
        'zarzamoras', 'frambuesa', 'frambuesas', 'kiwi', 'kiwis', 'pera', 'peras', 'mango',
        'mangos', 'arandano', 'arandanos', 'durazno', 'duraznos', 'guayaba', 'guayabas',
        'uva', 'uvas', 'mandarina', 'mandarinas', 'naranja', 'naranjas', 'toronja', 'toronjas',
        'pina', 'mamey', 'higo', 'higos', 'ciruela', 'ciruelas', 'tejocote'
      )
    ) {
      return {
        category: 'Frutas',
        subCategory: 'frutas',
        matchedFood: matchedFood?.category === 'Frutas' ? matchedFood : (SMAE_DATABASE.find(f => f.category === 'Frutas') || null)
      };
    }

    // 4. VEGETABLES (Explicit vegetable names)
    if (
      hasWord(
        'verdura', 'verduras', 'lechuga', 'pepino', 'espinaca', 'espinacas', 'jitomate',
        'tomate', 'calabacita', 'calabacitas', 'calabaza', 'chayote', 'nopal', 'nopales',
        'champinon', 'champinones', 'seta', 'setas', 'hongo', 'hongos', 'brocoli',
        'coliflor', 'zanahoria', 'zanahorias', 'apio', 'jicama', 'pimiento', 'pimientos',
        'ejote', 'ejotes', 'acelga', 'acelgas', 'rabano', 'rabanos', 'esparrago', 'esparragos',
        'betabel', 'cilantro', 'perejil', 'germinado', 'alfalfa'
      )
    ) {
      const isCooked = hasWord('cocida', 'cocido', 'asado', 'asada', 'vapor', 'sopa', 'caldo');
      const sub = isCooked ? 'cocidas_guisados' : 'ensalada_fresca';
      return {
        category: 'Verduras',
        subCategory: sub,
        matchedFood: matchedFood?.category === 'Verduras' ? matchedFood : (SMAE_DATABASE.find(f => f.subCategory === sub) || null)
      };
    }

    // 5. DRESSINGS, DIPS & SPREADS (Aderezos, ranch, mayonesa, vinagreta, guacamole, crema, queso crema, pesto)
    // CRITICAL: Even if labeled "bajo en grasa", an aderezo is ALWAYS Grasas sin proteína!
    if (
      hasWord('aderezo', 'aderezos', 'ranch', 'cesar', 'vinagreta', 'vinagretas', 'mayonesa', 'guacamole', 'pesto') ||
      text.includes('queso crema') || text.includes('philadelphia') ||
      (hasWord('crema') && !hasWord('cacahuate', 'almendra', 'cereal', 'avena'))
    ) {
      return {
        category: 'Grasas sin proteína',
        subCategory: 'aderezos_untables',
        matchedFood: matchedFood?.category.startsWith('Grasas') ? matchedFood : (SMAE_DATABASE.find(f => f.name.includes('Aderezo')) || null)
      };
    }

    // 6. COOKING OILS & BUTTER
    if (hasWord('aceite', 'mantequilla', 'ghee', 'pam', 'aerosol')) {
      return {
        category: 'Grasas sin proteína',
        subCategory: 'aceites_cocina',
        matchedFood: matchedFood?.category.startsWith('Grasas') ? matchedFood : (SMAE_DATABASE.find(f => f.name.includes('Aceite')) || null)
      };
    }

    // 7. NUTS & SEEDS (Frutos secos)
    if (
      hasWord(
        'almendra', 'almendras', 'nuez', 'nueces', 'cacahuate', 'cacahuates', 'mani',
        'pistache', 'pistaches', 'chia', 'linaza', 'girasol', 'pepita', 'pepitas'
      ) || text.includes('crema de cacahuate') || text.includes('mantequilla de mani')
    ) {
      return {
        category: 'Grasas con proteína',
        subCategory: 'frutos_secos_semillas',
        matchedFood: matchedFood?.category.startsWith('Grasas') ? matchedFood : (SMAE_DATABASE.find(f => f.name.includes('Almendras')) || null)
      };
    }

    // 8. BREADS, TORTILLAS, CRACKERS, TOASTS (Pan de sandwich, tostadas, tortillas, galletas saladas)
    if (
      hasWord(
        'pan', 'bimbo', 'tortilla', 'tortillas', 'tostada', 'tostadas', 'salmas', 'sanissimo',
        'habanera', 'pita', 'bolillo', 'telera', 'bagel', 'wrap', 'cracker', 'salada'
      ) || text.includes('rice cake') || text.includes('galleta de arroz')
    ) {
      return {
        category: 'Cereales sin grasa',
        subCategory: 'pan_tortilla',
        matchedFood: matchedFood?.category.startsWith('Cereales') ? matchedFood : (SMAE_DATABASE.find(f => f.name.includes('Pan de caja integral')) || null)
      };
    }

    // 9. BREAKFAST CEREALS (Avena, amaranto, cereal de caja)
    if (hasWord('avena', 'amaranto', 'granola', 'salvado', 'cheerios') || text.includes('corn flakes')) {
      return {
        category: 'Cereales sin grasa',
        subCategory: 'cereal_desayuno',
        matchedFood: matchedFood?.category.startsWith('Cereales') ? matchedFood : (SMAE_DATABASE.find(f => f.name.includes('Avena')) || null)
      };
    }

    // 10. STARCHY SIDES (Arroz, pastas, papa, camote, elote, quinoa)
    if (hasWord('arroz', 'pasta', 'spaghetti', 'fideo', 'codito', 'papa', 'papas', 'camote', 'elote', 'quinoa')) {
      return {
        category: 'Cereales sin grasa',
        subCategory: 'guarnicion_almidon',
        matchedFood: matchedFood?.category.startsWith('Cereales') ? matchedFood : (SMAE_DATABASE.find(f => f.name.includes('Arroz')) || null)
      };
    }

    // 11. LEGUMES
    if (hasWord('frijol', 'frijoles', 'lenteja', 'lentejas', 'garbanzo', 'garbanzos', 'haba', 'habas')) {
      return {
        category: 'Leguminosas',
        subCategory: 'leguminosas',
        matchedFood: matchedFood || SMAE_DATABASE.find(f => f.category === 'Leguminosas') || null
      };
    }

    // 12. BREAKFAST & SANDWICH PROTEINS (Jamón, huevo, claras, quesos frescos)
    if (hasWord('jamon', 'pavo', 'huevo', 'huevos', 'clara', 'claras', 'panela', 'oaxaca', 'cottage', 'requeson')) {
      return {
        category: 'AOA bajo en grasa',
        subCategory: 'desayuno_embutidos',
        matchedFood: matchedFood?.category.startsWith('AOA') ? matchedFood : (SMAE_DATABASE.find(f => f.name.includes('Jamón')) || null)
      };
    }

    // 13. MAIN DISH MEATS & SEAFOOD (Pollo, res, carne, pescado, mariscos)
    // CRITICAL: Must use hasWord so 'res' NEVER matches 'fresas' or 'fresco'!
    if (
      hasWord(
        'pollo', 'pechuga', 'pescado', 'filete', 'res', 'carne', 'atun', 'camaron',
        'camarones', 'salmon', 'tilapia', 'molida', 'cerdo', 'lomo', 'bistec',
        'sirloin', 'arrachera', 'ternera'
      )
    ) {
      return {
        category: 'AOA muy bajo en grasa',
        subCategory: 'plato_fuerte',
        matchedFood: matchedFood?.category.startsWith('AOA') ? matchedFood : (SMAE_DATABASE.find(f => f.name.includes('Pechuga de pollo')) || null)
      };
    }

    // 14. DAIRY
    if (hasWord('yogurt', 'yogur', 'yoghurt', 'kefir')) {
      return {
        category: 'Lácteos descremados',
        subCategory: 'lacteos_solidos',
        matchedFood: matchedFood || SMAE_DATABASE.find(f => f.name.includes('Yogurt')) || null
      };
    }
    if (hasWord('leche')) {
      return {
        category: 'Lácteos descremados',
        subCategory: 'lacteos_liquidos',
        matchedFood: matchedFood || SMAE_DATABASE.find(f => f.name.includes('Leche')) || null
      };
    }

    // 15. Matched Food fallback (if found with tags / scoring)
    if (matchedFood) {
      return {
        category: matchedFood.category,
        subCategory: matchedFood.subCategory || '',
        matchedFood
      };
    }

    // 16. Fallback based on group string
    let fallbackCategory = 'Verduras';
    let fallbackSub = 'ensalada_fresca';
    if (cleanGroup.includes('fruta') || cleanGroup === 'fru') { fallbackCategory = 'Frutas'; fallbackSub = 'frutas'; }
    else if (cleanGroup.includes('cereal') || cleanGroup.includes('cer')) { fallbackCategory = 'Cereales sin grasa'; fallbackSub = 'pan_tortilla'; }
    else if (cleanGroup.includes('aoa') || cleanGroup.includes('poa') || cleanGroup.includes('animal')) { fallbackCategory = 'AOA bajo en grasa'; fallbackSub = 'plato_fuerte'; }
    else if (cleanGroup.includes('lacteo') || cleanGroup.includes('lac')) { fallbackCategory = 'Lácteos descremados'; fallbackSub = 'lacteos_liquidos'; }
    else if (cleanGroup.includes('grasa') || cleanGroup.includes('gra')) { fallbackCategory = 'Grasas sin proteína'; fallbackSub = 'aderezos_untables'; }

    return {
      category: fallbackCategory,
      subCategory: fallbackSub,
      matchedFood: null
    };
  }

  private parsePortion(qtyStr: string): { value: number; unit: 'ml' | 'grams' | 'cups' | 'tbsp' | 'tsp' | 'pieces' | 'unknown' } {
    const raw = (qtyStr || '').toLowerCase().trim();
    if (!raw) return { value: 1, unit: 'unknown' };

    // Separate main portion (outside parentheses) from secondary parenthetical portion (e.g. "(120 g)")
    // Example: "1 taza (120 g)" -> main: "1 taza", paren: "120 g"
    const parenMatch = raw.match(/\(([^)]+)\)/);
    const parenPart = parenMatch ? parenMatch[1].trim() : '';
    const outsidePart = raw.replace(/\([^)]*\)/g, ' ').trim();

    const parseSegment = (text: string) => {
      if (!text) return null;
      const normalized = text
        .replace(/(\d+)([a-zA-Z]+)/g, '$1 $2')
        .replace(/([a-zA-Z]+)(\d+)/g, '$1 $2')
        .trim();

      let value = 0;
      let hasNumber = false;

      // Mixed fraction: "1 1/2", "2 1/4"
      const mixedMatch = normalized.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)/);
      if (mixedMatch) {
        value = parseInt(mixedMatch[1], 10) + (parseInt(mixedMatch[2], 10) / parseInt(mixedMatch[3], 10));
        hasNumber = true;
      } else {
        // Simple fraction: "1/2", "3/4"
        const fracMatch = normalized.match(/(\d+)\s*\/\s*(\d+)/);
        if (fracMatch) {
          value = parseInt(fracMatch[1], 10) / parseInt(fracMatch[2], 10);
          hasNumber = true;
        } else if (/\b(medio|media)\b/i.test(normalized)) {
          value = 0.5;
          hasNumber = true;
        } else if (/\b(cuarto|un cuarto)\b/i.test(normalized)) {
          value = 0.25;
          hasNumber = true;
        } else {
          const numMatch = normalized.match(/\d+([.,]\d+)?/);
          if (numMatch) {
            value = parseFloat(numMatch[0].replace(',', '.'));
            hasNumber = true;
          }
        }
      }

      if (!hasNumber || isNaN(value) || value <= 0) {
        value = 0;
      }

      let unit: 'ml' | 'grams' | 'cups' | 'tbsp' | 'tsp' | 'pieces' | 'unknown' = 'unknown';

      // Check specific volumetric and count units first before short unit strings
      if (/\b(tazas?|tzas?|tza|tz|cups?)\b/i.test(normalized)) {
        unit = 'cups';
      } else if (/\b(cdas?|cda|cucharadas?|tbsp)\b/i.test(normalized)) {
        unit = 'tbsp';
      } else if (/\b(cditas?|cdita|cctas?|cucharaditas?|tsp)\b/i.test(normalized)) {
        unit = 'tsp';
      } else if (/\b(piezas?|pzas?|pza|pz|pzs|rebanadas?|rebanada|latas?|lata|disparos?|disparo|filetes?|sobres?)\b/i.test(normalized)) {
        unit = 'pieces';
      } else if (/\b(vasos?)\b/i.test(normalized)) {
        unit = 'ml';
        value = value > 0 ? value * 240 : 240;
      } else if (/\b(ml|mls|mililitros?|cc|cm3)\b/i.test(normalized)) {
        unit = 'ml';
      } else if (/\b(l|lt|lts|litros?)\b/i.test(normalized)) {
        unit = 'ml';
        value = value * 1000;
      } else if (/\b(kg|kgs|kilos?|kilogramos?)\b/i.test(normalized)) {
        unit = 'grams';
        value = value * 1000;
      } else if (/\b(g|gr|grs|gramos?)\b/i.test(normalized)) {
        unit = 'grams';
      }

      return { value, unit, hasNumber };
    };

    // 1. Try outside parentheses first (the primary stated measure)
    const primary = parseSegment(outsidePart);
    if (primary && primary.hasNumber && primary.unit !== 'unknown') {
      return { value: primary.value, unit: primary.unit };
    }

    // 2. If primary had a number but unknown unit, check if parentheses specifies the unit or grams
    if (primary && primary.hasNumber && parenPart) {
      const secondary = parseSegment(parenPart);
      if (secondary && secondary.unit !== 'unknown') {
        if (secondary.hasNumber && secondary.value > 0) {
          return { value: secondary.value, unit: secondary.unit };
        }
        return { value: primary.value, unit: secondary.unit };
      }
      return { value: primary.value, unit: 'unknown' };
    }

    // 3. Try parsing parenPart if outsidePart had no number
    if (parenPart) {
      const secondary = parseSegment(parenPart);
      if (secondary && secondary.hasNumber) {
        return { value: secondary.value, unit: secondary.unit };
      }
    }

    // 4. Fallback to parsing the entire raw string
    const fallback = parseSegment(raw);
    if (fallback && fallback.hasNumber) {
      return { value: fallback.value, unit: fallback.unit };
    }

    return { value: 1, unit: 'unknown' };
  }

  private calculateEquivalents(parsed: { value: number; unit: string }, matchedFood: SmaeFood | null): number {
    const { value, unit } = parsed;

    if (!matchedFood) {
      if (unit === 'ml') return Math.max(0.5, value / 240);
      if (unit === 'cups' || unit === 'pieces' || unit === 'tbsp' || unit === 'tsp') return Math.max(0.5, value);
      if (unit === 'grams') return Math.max(0.5, value / 100);
      return 1;
    }

    const foodUnit = (matchedFood.unit || '').toLowerCase().trim();
    const isCupInDb = foodUnit.includes('taza') || foodUnit.includes('tza');
    const isTbspInDb = foodUnit.includes('cucharada');
    const isTspInDb = foodUnit.includes('cucharadita');
    const isPieceInDb = foodUnit.includes('pieza') || foodUnit.includes('rebanada');
    const isGramsInDb = foodUnit === 'gramos' || foodUnit === 'g';

    // Unit: Milliliters (Volume)
    if (unit === 'ml') {
      if (matchedFood.gramsEquivalent) {
        return value / matchedFood.gramsEquivalent;
      }
      if (isCupInDb) {
        return value / (matchedFood.amountValue * 240);
      }
      if (isTspInDb) {
        return value / (matchedFood.amountValue * 5);
      }
      if (isTbspInDb) {
        return value / (matchedFood.amountValue * 15);
      }
      if (isGramsInDb) {
        return value / matchedFood.amountValue;
      }
      return value / 240;
    }

    // Unit: Grams (Weight)
    if (unit === 'grams') {
      // Guardrail: If value is tiny (<= 5), it represents portions/pieces, not 1 gram
      if (value <= 5) {
        return value;
      }
      if (matchedFood.gramsEquivalent) {
        return value / matchedFood.gramsEquivalent;
      }
      if (isGramsInDb) {
        return value / matchedFood.amountValue;
      }
      if (isCupInDb) {
        return value / (matchedFood.amountValue * 240);
      }
      return value / matchedFood.amountValue;
    }

    // Unit: Cups
    if (unit === 'cups') {
      if (isCupInDb) {
        return value / matchedFood.amountValue;
      }
      if (matchedFood.gramsEquivalent) {
        return (value * 240) / matchedFood.gramsEquivalent;
      }
      if (isGramsInDb) {
        return (value * 240) / matchedFood.amountValue;
      }
      return value / matchedFood.amountValue;
    }

    // Unit: Tablespoon (cda ≈ 15g / 15ml)
    if (unit === 'tbsp') {
      if (isTbspInDb) return value / matchedFood.amountValue;
      if (isTspInDb) return (value * 3) / matchedFood.amountValue;
      if (matchedFood.gramsEquivalent) return (value * 15) / matchedFood.gramsEquivalent;
      if (isGramsInDb) return (value * 15) / matchedFood.amountValue;
      return value / matchedFood.amountValue;
    }

    // Unit: Teaspoon (cdita ≈ 5g / 5ml)
    if (unit === 'tsp') {
      if (isTspInDb) return value / matchedFood.amountValue;
      if (isTbspInDb) return (value / 3) / matchedFood.amountValue;
      if (matchedFood.gramsEquivalent) return (value * 5) / matchedFood.gramsEquivalent;
      if (isGramsInDb) return (value * 5) / matchedFood.amountValue;
      return value / matchedFood.amountValue;
    }

    // Unit: Pieces / slices
    if (unit === 'pieces') {
      if (isPieceInDb) {
        return value / matchedFood.amountValue;
      }
      // If food in DB is in grams (e.g. 30g meat), 1 piece is 1 equivalent
      if (isGramsInDb && matchedFood.amountValue >= 15) {
        return value;
      }
      return value / (matchedFood.amountValue || 1);
    }

    // Fallback: No unit detected or unknown
    if (isGramsInDb && value >= 20) {
      return value / matchedFood.amountValue;
    }
    if (matchedFood.gramsEquivalent && value >= 50) {
      return value / matchedFood.gramsEquivalent;
    }
    if (value <= 5) {
      return value / (matchedFood.amountValue || 1);
    }
    return value / (matchedFood.amountValue || 1);
  }

  private formatCandidatePortion(food: SmaeFood, equivalents: number): string {
    const scaledAmount = equivalents * food.amountValue;
    const foodUnit = (food.unit || '').toLowerCase().trim();
    const isGrams = foodUnit === 'gramos' || foodUnit === 'g';
    const isCupUnit = foodUnit.includes('taza') || foodUnit.includes('tza');

    if (isCupUnit) {
      const formattedAmountStr = this.formatFractionOrDecimal(scaledAmount);
      const displayUnit = scaledAmount > 1.05 ? 'tzas' : 'tza';
      if (food.gramsEquivalent) {
        const scaledGrams = Math.max(10, Math.round(equivalents * food.gramsEquivalent));
        return `${formattedAmountStr} ${displayUnit} (${scaledGrams}g)`;
      }
      return `${formattedAmountStr} ${displayUnit}`;
    }

    if (isGrams) {
      const formattedAmount = Math.max(10, Math.round(scaledAmount));
      return `${formattedAmount} gramos`;
    }

    const formattedAmountStr = this.formatFractionOrDecimal(scaledAmount);
    let displayUnit = food.unit;
    if (scaledAmount > 1.05) {
      if (foodUnit.startsWith('pieza')) displayUnit = 'piezas';
      else if (foodUnit.startsWith('rebanada')) displayUnit = 'rebanadas';
      else if (foodUnit.startsWith('cucharadita')) displayUnit = 'cucharaditas';
      else if (foodUnit.startsWith('cucharada')) displayUnit = 'cucharadas';
      else if (foodUnit.startsWith('disparo')) displayUnit = 'disparos';
      else if (foodUnit.startsWith('vaso')) displayUnit = 'vasos';
      else if (food.unit.endsWith('a') || food.unit.endsWith('o')) displayUnit = `${food.unit}s`;
    } else {
      if (foodUnit.startsWith('piezas')) displayUnit = 'pieza';
      else if (foodUnit.startsWith('rebanadas')) displayUnit = 'rebanada';
      else if (foodUnit.startsWith('cucharaditas')) displayUnit = 'cucharadita';
      else if (foodUnit.startsWith('cucharadas')) displayUnit = 'cucharada';
      else if (foodUnit.startsWith('disparos')) displayUnit = 'disparo';
      else if (foodUnit.startsWith('vasos')) displayUnit = 'vaso';
    }

    return `${formattedAmountStr} ${displayUnit}`;
  }

  private formatFractionOrDecimal(val: number): string {
    if (val <= 0 || isNaN(val)) return '1';

    const whole = Math.floor(val);
    const frac = Math.round((val - whole) * 100) / 100;

    let fracStr = '';
    if (Math.abs(frac - 0.25) < 0.05) fracStr = '1/4';
    else if (Math.abs(frac - 0.33) < 0.06 || Math.abs(frac - 0.34) < 0.06) fracStr = '1/3';
    else if (Math.abs(frac - 0.5) < 0.06) fracStr = '1/2';
    else if (Math.abs(frac - 0.66) < 0.06 || Math.abs(frac - 0.67) < 0.06) fracStr = '2/3';
    else if (Math.abs(frac - 0.75) < 0.06) fracStr = '3/4';

    if (fracStr) {
      return whole > 0 ? `${whole} ${fracStr}` : fracStr;
    }

    const rounded = Math.round(val * 10) / 10;
    return rounded > 0 ? `${rounded}` : '1/2';
  }

  generateSmaeReplacements(ingredient: any): string[] {
    if (!this.canReplace(ingredient)) return [];
    const nameLower = (ingredient.nombre || '').toLowerCase();
    const { category, subCategory, matchedFood } = this.inferCategoryAndSubcategory(ingredient);

    const parsedPortion = this.parsePortion(ingredient.cantidad);
    let equivalents = this.calculateEquivalents(parsedPortion, matchedFood);

    // Guardrails against zero, NaN or abnormal equivalents
    if (isNaN(equivalents) || equivalents < 0.25) {
      equivalents = 1;
    } else if (equivalents > 10) {
      equivalents = 1;
    }

    // Compatible category matcher
    const isCategoryCompatible = (cat1: string, cat2: string) => {
      if (cat1 === cat2) return true;
      if (cat1.startsWith('Lácteos') && cat2.startsWith('Lácteos')) return true;
      if (cat1.startsWith('AOA') && cat2.startsWith('AOA')) return true;
      if (cat1.startsWith('Cereales') && cat2.startsWith('Cereales')) return true;
      if (cat1.startsWith('Grasas') && cat2.startsWith('Grasas')) return true;
      return false;
    };

    const clean = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const stem = (w: string) => {
      let s = clean(w);
      if (s.endsWith('ces')) s = s.slice(0, -3) + 'z';
      else if (s.endsWith('es')) s = s.slice(0, -2);
      else if (s.endsWith('s') && !s.endsWith('is')) s = s.slice(0, -1);
      return s;
    };
    const targetClean = clean(nameLower);

    // Exclude the food being substituted
    const isSameFood = (food: SmaeFood) => {
      const fNameClean = clean(food.name);
      if (matchedFood && food.name === matchedFood.name) return true;
      if (targetClean.includes(fNameClean) || fNameClean.includes(targetClean)) return true;
      const fWords = fNameClean.split(/\s+/).map(stem).filter(w => w.length >= 3 && !this.STOPWORDS.has(w));
      const tWords = targetClean.split(/\s+/).map(stem).filter(w => w.length >= 3 && !this.STOPWORDS.has(w));
      const overlap = fWords.filter(w => tWords.includes(w));
      return overlap.length >= 2 || (overlap.length === 1 && fWords.length <= 2 && tWords.length <= 2);
    };

    const eligibleCandidates = SMAE_DATABASE.filter(food =>
      isCategoryCompatible(food.category, category) && !isSameFood(food)
    );

    // Contextual & Culinary Affinity:
    // Tier 1: Exactly matching culinary subcategory (e.g. bread with bread/tortilla, dressing with dressing/spread)
    const tier1 = subCategory ? eligibleCandidates.filter(f => f.subCategory === subCategory) : [];

    // Shuffle helper (Fisher-Yates)
    const shuffle = (list: SmaeFood[]) => {
      const arr = [...list];
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    };

    let selectedCandidates: SmaeFood[] = [];
    if (tier1.length >= 3) {
      selectedCandidates = shuffle(tier1).slice(0, 5);
    } else {
      const rest = eligibleCandidates.filter(f => !tier1.includes(f));
      selectedCandidates = [...shuffle(tier1), ...shuffle(rest)].slice(0, 5);
    }

    // Format final 5 portion suggestions
    return selectedCandidates.map(food => {
      const portionText = this.formatCandidatePortion(food, equivalents);
      return `${food.emoji} ${food.name}: ${portionText}`;
    });
  }

  closeReplacements() {
    this.selectedIngredientForReplacement.set(null);
  }

  getMacroPercentage(grams: number, type: 'prot' | 'carb' | 'fat'): number {
    // Estimate percentages based on typical calorie count: Prot: 4kcal/g, Carb: 4kcal/g, Fat: 9kcal/g
    const calories = this.parsedMenu()?.calorias_totales || 2000;
    if (type === 'prot') return Math.round(((grams * 4) / calories) * 100);
    if (type === 'carb') return Math.round(((grams * 4) / calories) * 100);
    if (type === 'fat') return Math.round(((grams * 9) / calories) * 100);
    return 0;
  }

  getMealTimeColorClasses(tiempo: string = ''): {
    badgeClass: string;
    timelineDotClass: string;
    recipeBtnClass: string;
    topLineClass: string;
    placeholderClass: string;
    fallbackIcon: string;
  } {
    const cleanTiempo = tiempo.toLowerCase();

    const fallbackIcon = cleanTiempo.includes('licuado') || cleanTiempo.includes('jugo')
      ? 'local_drink'
      : cleanTiempo.includes('colación') || cleanTiempo.includes('colacion') || cleanTiempo.includes('snack')
        ? 'eco'
        : cleanTiempo.includes('desayuno')
          ? 'breakfast_dining'
          : cleanTiempo.includes('comida')
            ? 'lunch_dining'
            : cleanTiempo.includes('cena')
              ? 'dinner_dining'
              : 'restaurant';

    // Morning / Breakfast (Yellow/Amber)
    if (
      cleanTiempo.includes('desayuno') || 
      cleanTiempo.includes('licuado') || 
      cleanTiempo.includes('colación 1') || 
      cleanTiempo.includes('matutina') || 
      cleanTiempo.includes('mañana')
    ) {
      return {
        badgeClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/25 px-2 py-0.5 rounded-lg',
        timelineDotClass: 'border-amber-400 bg-amber-400',
        recipeBtnClass: 'text-amber-500 bg-amber-500/5 border-amber-500/10 hover:bg-amber-500 hover:text-white hover:border-amber-500 hover:shadow-amber-500/20',
        topLineClass: 'bg-gradient-to-r from-yellow-400 to-amber-300',
        placeholderClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
        fallbackIcon
      };
    }
    
    // Tarde / Comida (Orange)
    if (
      cleanTiempo.includes('comida') || 
      cleanTiempo.includes('colación 2') || 
      cleanTiempo.includes('vespertina') || 
      cleanTiempo.includes('tarde')
    ) {
      return {
        badgeClass: 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border border-orange-500/25 px-2 py-0.5 rounded-lg',
        timelineDotClass: 'border-orange-500 bg-orange-500',
        recipeBtnClass: 'text-orange-500 bg-orange-500/5 border-orange-500/10 hover:bg-orange-500 hover:text-white hover:border-orange-500 hover:shadow-orange-500/20',
        topLineClass: 'bg-gradient-to-r from-orange-500 to-amber-400',
        placeholderClass: 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20',
        fallbackIcon
      };
    }
    
    // Noche / Cena (Indigo/Violet)
    return {
      badgeClass: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/25 px-2 py-0.5 rounded-lg',
      timelineDotClass: 'border-indigo-500 bg-indigo-500',
      recipeBtnClass: 'text-indigo-500 bg-indigo-500/5 border-indigo-500/10 hover:bg-indigo-500 hover:text-white hover:border-indigo-500 hover:shadow-indigo-500/20',
      topLineClass: 'bg-gradient-to-r from-indigo-500 to-violet-300',
      placeholderClass: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20',
      fallbackIcon
    };
  }

  getIngredientIcon(grupo?: string, nombre: string = ''): { name: string; colorClass: string; bgClass: string; borderClass: string; imageSrc: string } {
    const normalize = (s: string) =>
      (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

    const cleanGroup = normalize(grupo || '');
    // Strip negative qualifiers like "sin azucar" / "sin sal" before keyword matching
    const cleanNombre = normalize(nombre)
      .replace(/\bsin\s+(azucar|sal|grasa|aceite|lactosa|gluten)\b/g, ' ')
      .replace(/\bs\/a\b/g, ' ')
      .trim();

    const matchesWord = (str: string, keywords: string[]) =>
      keywords.some((kw) => new RegExp(`(^|[^a-z0-9])${kw}`, 'i').test(str));

    const matchesExactWord = (str: string, keywords: string[]) =>
      keywords.some((kw) => new RegExp(`(^|[^a-z0-9])${kw}($|[^a-z0-9])`, 'i').test(str));

    const icons = {
      grasas: {
        name: 'water_drop',
        colorClass: 'text-yellow-600 dark:text-yellow-500',
        bgClass: 'bg-yellow-500/10 dark:bg-yellow-500/20',
        borderClass: 'border-l-yellow-500 dark:border-l-yellow-400',
        imageSrc: '/images/illustrations/food-grasas.webp'
      },
      leguminosas: {
        name: 'grain',
        colorClass: 'text-rose-600 dark:text-rose-400',
        bgClass: 'bg-rose-600/10 dark:bg-rose-500/20',
        borderClass: 'border-l-rose-600 dark:border-l-rose-400',
        imageSrc: '/images/illustrations/food-leguminosas.webp'
      },
      lacteos: {
        name: 'opacity',
        colorClass: 'text-cyan-500 dark:text-cyan-400',
        bgClass: 'bg-cyan-500/10 dark:bg-cyan-500/20',
        borderClass: 'border-l-cyan-500 dark:border-l-cyan-400',
        imageSrc: '/images/illustrations/food-lacteos.webp'
      },
      poa: {
        name: 'restaurant',
        colorClass: 'text-rose-500 dark:text-rose-400',
        bgClass: 'bg-rose-500/10 dark:bg-rose-500/20',
        borderClass: 'border-l-rose-500 dark:border-l-rose-400',
        imageSrc: '/images/illustrations/food-poa.webp'
      },
      cereales: {
        name: 'bakery_dining',
        colorClass: 'text-orange-500 dark:text-orange-400',
        bgClass: 'bg-orange-500/10 dark:bg-orange-500/20',
        borderClass: 'border-l-orange-500 dark:border-l-orange-400',
        imageSrc: '/images/illustrations/food-cereales.webp'
      },
      frutas: {
        name: 'nutrition',
        colorClass: 'text-rose-500 dark:text-rose-400',
        bgClass: 'bg-rose-500/10 dark:bg-rose-500/20',
        borderClass: 'border-l-emerald-500 dark:border-l-emerald-400',
        imageSrc: '/images/illustrations/food-frutas.webp'
      },
      verduras: {
        name: 'spa',
        colorClass: 'text-emerald-500 dark:text-emerald-400',
        bgClass: 'bg-emerald-500/10 dark:bg-emerald-500/20',
        borderClass: 'border-l-emerald-500 dark:border-l-emerald-400',
        imageSrc: '/images/illustrations/food-verduras.webp'
      },
      agua: {
        name: 'local_drink',
        colorClass: 'text-sky-500 dark:text-sky-400',
        bgClass: 'bg-sky-500/10 dark:bg-sky-500/20',
        borderClass: 'border-l-sky-500 dark:border-l-sky-400',
        imageSrc: '/images/illustrations/food-agua.webp'
      },
      azucares: {
        name: 'cake',
        colorClass: 'text-pink-500 dark:text-pink-400',
        bgClass: 'bg-pink-500/10 dark:bg-pink-500/20',
        borderClass: 'border-l-pink-500 dark:border-l-pink-400',
        imageSrc: '/images/illustrations/food-azucares.webp'
      },
      libres: {
        name: 'eco',
        colorClass: 'text-teal-500 dark:text-teal-400',
        bgClass: 'bg-teal-500/10 dark:bg-teal-500/20',
        borderClass: 'border-l-teal-500 dark:border-l-teal-400',
        imageSrc: '/images/illustrations/food-libres.webp'
      }
    };

    // 1. Trust explicit SMAE group label first when provided
    if (cleanGroup) {
      if (cleanGroup.includes('grasa') || cleanGroup.includes('aceite')) return icons.grasas;
      if (cleanGroup.includes('leguminosa')) return icons.leguminosas;
      if (cleanGroup.includes('lacteo')) return icons.lacteos;
      if (cleanGroup.includes('animal') || cleanGroup.includes('poa') || cleanGroup.includes('proteina')) return icons.poa;
      if (cleanGroup.includes('cereal') || cleanGroup.includes('tuberculo')) return icons.cereales;
      if (cleanGroup.includes('fruta')) return icons.frutas;
      if (cleanGroup.includes('verdura')) return icons.verduras;
      if (cleanGroup.includes('azucar')) return icons.azucares;
      if (cleanGroup.includes('libre') || cleanGroup.includes('condimento')) return icons.libres;
      if (cleanGroup.includes('agua') || cleanGroup.includes('bebida') || cleanGroup.includes('liquido')) return icons.agua;
    }

    // 2. Word-boundary food-name classification (avoids false substring matches like "ate" in "aguacate"/"cacahuates")
    if (matchesWord(cleanNombre, [
      'aguacate', 'aceite', 'almendra', 'nuez', 'nueces', 'cacahuate', 'chia', 'semilla',
      'mantequilla', 'margarina', 'mayonesa', 'crema', 'pistache', 'girasol',
      'ajonjoli', 'tahini', 'coco', 'aderezo', 'pepita', 'linaza', 'aceituna', 'guacamole'
    ])) {
      return icons.grasas;
    }

    if (matchesWord(cleanNombre, [
      'frijol', 'lenteja', 'garbanzo', 'haba', 'soya', 'alubia', 'edamame', 'hummus'
    ])) {
      return icons.leguminosas;
    }

    if (matchesWord(cleanNombre, [
      'yogurt', 'yogur', 'leche', 'yakult', 'kefir', 'jocoque'
    ])) {
      return icons.lacteos;
    }

    if (matchesWord(cleanNombre, [
      'pollo', 'pechuga', 'carne', 'bistec', 'filete', 'milanesa', 'arrachera', 'machaca',
      'pescado', 'atun', 'salmon', 'sardina', 'camaron', 'marisco', 'pulpo', 'cerdo', 'pavo',
      'jamon', 'huevo', 'claras', 'yema', 'queso', 'panela', 'requeson', 'cottage', 'oaxaca',
      'ternera', 'tofu', 'tempeh', 'salchicha', 'tocino', 'embutido'
    ]) || matchesExactWord(cleanNombre, ['res'])) {
      return icons.poa;
    }

    if (matchesWord(cleanNombre, [
      'avena', 'tortilla', 'tostada', 'pasta', 'arroz', 'elote', 'papa', 'camote', 'quinoa',
      'salvado', 'galleta', 'cruton', 'harina', 'maicena', 'muesli', 'granola', 'barrita',
      'crepa', 'bagel', 'croissant', 'bolillo', 'telera', 'salmas', 'susanitas', 'sanissimo',
      'totopos', 'trigo', 'centeno', 'cebada', 'maiz', 'hotcake', 'mollete', 'sandwich', 'wrap'
    ]) || matchesExactWord(cleanNombre, ['pan', 'panes'])) {
      return icons.cereales;
    }

    if (matchesWord(cleanNombre, [
      'pina', 'fresa', 'papaya', 'manzana', 'platano', 'banan', 'durazno', 'melon', 'sandia',
      'mango', 'kiwi', 'naranja', 'toronja', 'mandarina', 'guayaba', 'tuna', 'ciruela',
      'frambuesa', 'zarzamora', 'arandano', 'mora', 'berries', 'chabacano', 'mamey', 'guanabana', 'tejocote'
    ]) || matchesExactWord(cleanNombre, ['uva', 'uvas', 'pera', 'peras', 'higo', 'higos'])) {
      return icons.frutas;
    }

    if (matchesWord(cleanNombre, [
      'espinac', 'lechuga', 'apio', 'pepino', 'jitomate', 'tomate', 'cebolla', 'germinado',
      'alfalfa', 'champin', 'seta', 'hongo', 'calabac', 'zanahori', 'pimiento', 'nopal',
      'ejote', 'coliflor', 'brocoli', 'esparrago', 'betabel', 'acelga', 'chayote', 'jicama',
      'rabano', 'chicharo', 'repollo', 'verdura', 'ensalada', 'portobello', 'puerro', 'verdolaga', 'pepino'
    ]) || matchesExactWord(cleanNombre, ['col', 'chile', 'chiles'])) {
      return icons.verduras;
    }

    if (matchesWord(cleanNombre, [
      'agua', 'hielo', 'licuado', 'jugo', 'jamaica', 'horchata', 'tamarindo', 'suero', 'refresco', 'soda'
    ])) {
      return icons.agua;
    }

    if (matchesWord(cleanNombre, [
      'azucar', 'miel', 'mermelada', 'cajeta', 'piloncillo', 'maple', 'agave', 'chocolate', 'nutella', 'dulce'
    ]) || matchesExactWord(cleanNombre, ['ate'])) {
      return icons.azucares;
    }

    if (matchesWord(cleanNombre, [
      'limon', 'pimienta', 'canela', 'vainilla', 'vinagre', 'mostaza', 'stevia', 'splenda', 'monk',
      'edulcorante', 'oregano', 'comino', 'paprika', 'curcuma', 'jengibre', 'cilantro', 'perejil',
      'epazote', 'salsa', 'tajin', 'especia', 'condimento', 'cafe', 'infus', 'manzanilla'
    ]) || matchesExactWord(cleanNombre, ['sal', 'ajo', 'te'])) {
      return icons.libres;
    }

    return icons.libres;
  }

  getCurrentMealTiempo(): string {
    const hour = new Date().getHours();
    if (hour >= 4 && hour < 9) {
      return 'desayuno';
    } else if (hour >= 9 && hour < 12) {
      return 'colación 1';
    } else if (hour >= 12 && hour < 15) {
      return 'comida';
    } else if (hour >= 15 && hour < 19) {
      return 'colación 2';
    } else {
      return 'cena';
    }
  }

  isCurrentMeal(tiempo: string): boolean {
    const currentTiempo = this.getCurrentMealTiempo();
    const t = tiempo.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const cleanCurrent = currentTiempo.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return t.includes(cleanCurrent) || cleanCurrent.includes(t);
  }

  private scrollToTop() {
    if (!this.isVisible()) return;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  scrollToCurrentMeal() {
    const sec = this.activeSection;
    const meals = sec?.tiempos_comida;
    if (!sec || !meals || meals.length === 0) return;

    // For weekly menus (Monday-Sunday), if viewing a day other than today, scroll to top instead
    if (!this.isViewingToday()) {
      this.scrollToTop();
      return;
    }

    // Prefer the focused meal (current time-of-day if uncompleted, else first upcoming uncompleted)
    let matchIdx = meals.findIndex((m: any, i: number) => this.isFocusedMeal(sec.nombre, m.tiempo, i));
    if (matchIdx === -1) {
      matchIdx = this.getCurrentMealIndex();
    }

    if (matchIdx !== -1) {
      this.scrollToMealCard(matchIdx);
    }
  }

  autoSelectDaySection() {
    const menu = this.parsedMenu();
    if (!menu || !menu.secciones || menu.secciones.length === 0) return;

    const weekdayIndex = new Date().getDay();
    const daysMap = [
      'domingo',
      'lunes',
      'martes',
      'miercoles',
      'jueves',
      'viernes',
      'sabado'
    ];
    const currentDayClean = daysMap[weekdayIndex];

    const cleanString = (str: string) => 
      str.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    // 1. Check if the menu is day-based or option-based
    const isDayBased = this.isDayBasedMenu();

    if (!isDayBased) {
      // Restore previously remembered option (e.g., Menú 1, Menú 2, Menú 3)
      const savedIdx = this.loadSelectedMenuOption(menu.secciones.length);
      if (savedIdx !== null) {
        this.activeSectionIdx.set(savedIdx);
      }
      return;
    }

    // 2. Find the section that matches today's day of week
    const matchIdx = menu.secciones.findIndex((sec: any) => {
      const secNameClean = cleanString(sec.nombre);
      return secNameClean.includes(currentDayClean);
    });

    if (matchIdx !== -1) {
      console.log(`PortalPlan: Auto selected day section index ${matchIdx} for today (${currentDayClean})`);
      this.activeSectionIdx.set(matchIdx);
    } else {
      console.log(`PortalPlan: Today is ${currentDayClean} but no matching section was found.`);
    }
  }
}
