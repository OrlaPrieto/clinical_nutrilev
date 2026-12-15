import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IconComponent } from '../../shared/components/atoms/icon/icon';
import { ButtonComponent } from '../../shared/components/atoms/button/button';
import {
  DishImageService,
  MissingDishItem,
} from '../../shared/services/dish-image.service';
import { ToastService } from '../../shared/services/toast.service';
import { DishImageManifestEntry } from '../../shared/data/dish-images-manifest';

@Component({
  selector: 'app-dish-images-page',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent, ButtonComponent],
  templateUrl: './dish-images.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DishImagesPage implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly toastService = inject(ToastService);
  readonly dishImageService = inject(DishImageService);

  activeTab = signal<'catalog' | 'missing'>('catalog');
  searchQuery = signal<string>('');
  debouncedSearchQuery = signal<string>('');
  loadingCatalog = signal<boolean>(false);

  // Pagination state
  currentPage = signal<number>(1);
  pageSize = signal<number>(40);
  private searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  // Missing dishes state
  loadingMissing = signal<boolean>(false);
  missingDishes = signal<MissingDishItem[]>([]);
  menusAnalyzed = signal<number>(0);
  hasLoadedMissing = signal<boolean>(false);

  // Upload / Edit modal state
  showModal = signal<boolean>(false);
  modalMode = signal<'create' | 'edit'>('create');
  editingSlug = signal<string | null>(null);
  dishNameInput = signal<string>('');
  previewUrl = signal<string | null>(null);
  optimizedBlob = signal<Blob | null>(null);
  optimizedSizeKB = signal<number | null>(null);
  isOptimizing = signal<boolean>(false);
  isSaving = signal<boolean>(false);
  isDragging = signal<boolean>(false);
  copiedTitle = signal<boolean>(false);
  copiedMissingList = signal<boolean>(false);

  // Delete confirmation modal state
  deletingEntry = signal<DishImageManifestEntry | null>(null);
  isDeleting = signal<boolean>(false);

  // Link-to-existing (dynamic alias) modal state
  linkingDish = signal<MissingDishItem | null>(null);
  linkSearchQuery = signal<string>('');
  isLinking = signal<boolean>(false);
  unlinkingAlias = signal<string | null>(null);

  readonly allEntries = this.dishImageService.entries;

  readonly filteredEntries = computed(() => {
    const q = this.debouncedSearchQuery().trim().toLowerCase();
    const list = this.allEntries();
    if (!q) return list;

    const normQ = q
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s-]/g, ' ')
      .trim();

    return list.filter((entry) => {
      const label = entry.slug.replace(/-/g, ' ');
      return label.includes(normQ) || entry.slug.includes(normQ);
    });
  });

  readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredEntries().length / this.pageSize()))
  );

  readonly safeCurrentPage = computed(() =>
    Math.min(this.currentPage(), this.totalPages())
  );

  readonly paginatedEntries = computed(() => {
    const page = this.safeCurrentPage();
    const size = this.pageSize();
    const start = (page - 1) * size;
    return this.filteredEntries().slice(start, start + size);
  });

  readonly paginationRangeLabel = computed(() => {
    const total = this.filteredEntries().length;
    if (total === 0) return '0 platillos';
    const start = (this.safeCurrentPage() - 1) * this.pageSize() + 1;
    const end = Math.min(total, this.safeCurrentPage() * this.pageSize());
    return `Mostrando ${start}–${end} de ${total} platillos`;
  });

  readonly visiblePageNumbers = computed<(number | 'ellipsis')[]>(() => {
    const total = this.totalPages();
    const current = this.safeCurrentPage();
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }

    const pages: (number | 'ellipsis')[] = [1];
    if (current > 3) pages.push('ellipsis');

    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);
    for (let p = start; p <= end; p++) {
      pages.push(p);
    }

    if (current < total - 2) pages.push('ellipsis');
    pages.push(total);
    return pages;
  });

  readonly liveSlugPreview = computed(() => {
    const fromInput = this.dishImageService.toSlug(this.dishNameInput());
    if (fromInput) return fromInput;
    return this.editingSlug() || '';
  });

  readonly hasSlugChanged = computed(() => {
    const oldSlug = this.editingSlug();
    const newSlug = this.liveSlugPreview();
    return Boolean(this.modalMode() === 'edit' && oldSlug && newSlug && oldSlug !== newSlug);
  });

  readonly canSave = computed(() => {
    if (this.isSaving() || this.isOptimizing() || !this.liveSlugPreview()) return false;
    if (this.modalMode() === 'create') {
      return Boolean(this.optimizedBlob());
    }
    return Boolean(this.optimizedBlob() || this.hasSlugChanged());
  });

  readonly similarExisting = computed(() => {
    const name = this.dishNameInput().trim();
    if (name.length < 3) return [];
    const currentEditSlug = this.editingSlug();
    return this.dishImageService
      .findSimilarDishes(name)
      .filter((item) => item.slug !== currentEditSlug);
  });

  readonly editingAliases = computed(() => {
    this.dishImageService.catalogVersion();
    const slug = this.editingSlug();
    if (this.modalMode() !== 'edit' || !slug) return [];
    return this.dishImageService.getAliasesForSlug(slug);
  });

  readonly linkCandidates = computed(() => {
    const target = this.linkingDish();
    if (!target) return [];

    const q = this.linkSearchQuery().trim().toLowerCase();
    if (!q) {
      const suggested = this.dishImageService.suggestLinkCandidates(target.platillo, 12);
      return suggested.length > 0 ? suggested : this.allEntries().slice(0, 12);
    }

    const normQ = q
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s-]/g, ' ')
      .trim();

    return this.allEntries()
      .filter((entry) => {
        const label = entry.slug.replace(/-/g, ' ');
        return label.includes(normQ) || entry.slug.includes(normQ);
      })
      .slice(0, 24);
  });

  ngOnInit(): void {
    this.refreshCatalog(true);
  }

  ngOnDestroy(): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = null;
    }
  }

  onSearchChange(value: string): void {
    this.searchQuery.set(value);
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = null;
    }

    if (!value.trim()) {
      this.debouncedSearchQuery.set('');
      this.currentPage.set(1);
      return;
    }

    this.searchDebounceTimer = setTimeout(() => {
      this.debouncedSearchQuery.set(value);
      this.currentPage.set(1);
      this.searchDebounceTimer = null;
    }, 150);
  }

  clearSearch(): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = null;
    }
    this.searchQuery.set('');
    this.debouncedSearchQuery.set('');
    this.currentPage.set(1);
  }

  goToPage(page: number): void {
    const clamped = Math.max(1, Math.min(page, this.totalPages()));
    if (clamped === this.safeCurrentPage()) return;
    this.currentPage.set(clamped);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  setPageSize(size: number): void {
    this.pageSize.set(Number(size));
    this.currentPage.set(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  goBack(): void {
    this.router.navigate(['/dashboard']);
  }

  async refreshCatalog(silent = false): Promise<void> {
    this.loadingCatalog.set(true);
    try {
      await this.dishImageService.refreshCatalog(true);
      if (!silent) {
        this.toastService.show('Catálogo sincronizado con Cloudflare R2', 'success');
      }
    } catch {
      if (!silent) {
        this.toastService.show('No se pudo sincronizar el catálogo en vivo', 'error');
      }
    } finally {
      this.loadingCatalog.set(false);
    }
  }

  selectTab(tab: 'catalog' | 'missing'): void {
    this.activeTab.set(tab);
    if (tab === 'missing' && !this.hasLoadedMissing()) {
      this.loadMissingDishes();
    }
  }

  async loadMissingDishes(): Promise<void> {
    this.loadingMissing.set(true);
    try {
      const res = await this.dishImageService.getMissingDishes();
      this.missingDishes.set(res.missing || []);
      this.menusAnalyzed.set(res.menusAnalyzed || 0);
      this.hasLoadedMissing.set(true);
    } catch {
      this.toastService.show('Error al analizar los menús recientes', 'error');
    } finally {
      this.loadingMissing.set(false);
    }
  }

  openCreateModal(prefillName = ''): void {
    this.resetModalState();
    this.modalMode.set('create');
    this.dishNameInput.set(prefillName);
    this.showModal.set(true);
  }

  openEditModal(entry: DishImageManifestEntry): void {
    this.resetModalState();
    this.modalMode.set('edit');
    this.editingSlug.set(entry.slug);
    this.dishNameInput.set(this.dishImageService.formatSlugLabel(entry.slug));
    this.previewUrl.set(this.dishImageService.buildImageUrl(entry));
    this.showModal.set(true);
  }

  switchToReplaceExisting(entry: DishImageManifestEntry): void {
    this.modalMode.set('edit');
    this.editingSlug.set(entry.slug);
    this.dishNameInput.set(this.dishImageService.formatSlugLabel(entry.slug));
    if (!this.optimizedBlob()) {
      this.previewUrl.set(this.dishImageService.buildImageUrl(entry));
    }
  }

  closeModal(): void {
    if (this.isSaving()) return;
    this.showModal.set(false);
    this.resetModalState();
  }

  private resetModalState(): void {
    const currentPreview = this.previewUrl();
    if (currentPreview && currentPreview.startsWith('blob:')) {
      URL.revokeObjectURL(currentPreview);
    }
    this.editingSlug.set(null);
    this.dishNameInput.set('');
    this.previewUrl.set(null);
    this.optimizedBlob.set(null);
    this.optimizedSizeKB.set(null);
    this.isOptimizing.set(false);
    this.isDragging.set(false);
    this.copiedTitle.set(false);
  }

  async copyMissingDishesList(): Promise<void> {
    const items = this.missingDishes();
    if (items.length === 0) return;
    const plainList = items.map((item) => item.platillo).join('\n');
    try {
      await navigator.clipboard.writeText(plainList);
      this.copiedMissingList.set(true);
      this.toastService.show(
        `${items.length} ${items.length === 1 ? 'platillo copiado' : 'platillos copiados'} al portapapeles`,
        'success'
      );
      setTimeout(() => this.copiedMissingList.set(false), 1800);
    } catch {
      this.toastService.show('No se pudo copiar la lista de platillos', 'error');
    }
  }

  async copyDishTitle(): Promise<void> {
    const text = this.dishNameInput().trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      this.copiedTitle.set(true);
      this.toastService.show('Título copiado al portapapeles', 'success');
      setTimeout(() => this.copiedTitle.set(false), 1800);
    } catch {
      this.toastService.show('No se pudo copiar el título', 'error');
    }
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(true);
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(false);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      this.handleFileSelection(file);
    }
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      this.handleFileSelection(file);
    }
    input.value = '';
  }

  private async handleFileSelection(file: File): Promise<void> {
    if (!file.type.startsWith('image/')) {
      this.toastService.show('Por favor selecciona un archivo de imagen válido (JPG, PNG o WebP)', 'error');
      return;
    }

    this.isOptimizing.set(true);
    try {
      const webpBlob = await this.optimizeToWebP(file, 800, 500, 0.84);
      const oldPreview = this.previewUrl();
      if (oldPreview && oldPreview.startsWith('blob:')) {
        URL.revokeObjectURL(oldPreview);
      }

      this.optimizedBlob.set(webpBlob);
      this.optimizedSizeKB.set(Math.round(webpBlob.size / 1024));
      this.previewUrl.set(URL.createObjectURL(webpBlob));
    } catch {
      this.toastService.show('No se pudo procesar la imagen seleccionada', 'error');
    } finally {
      this.isOptimizing.set(false);
    }
  }

  /**
   * Center-crops and converts any browser-readable image to an 800x500 WebP blob
   * before uploading, keeping payload size ~35-65 KB.
   */
  private optimizeToWebP(
    file: File,
    targetW: number,
    targetH: number,
    quality: number
  ): Promise<Blob> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const objUrl = URL.createObjectURL(file);

      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable'));
            return;
          }

          const srcRatio = img.width / img.height;
          const dstRatio = targetW / targetH;
          let sx = 0;
          let sy = 0;
          let sw = img.width;
          let sh = img.height;

          if (srcRatio > dstRatio) {
            sw = img.height * dstRatio;
            sx = (img.width - sw) / 2;
          } else {
            sh = img.width / dstRatio;
            sy = (img.height - sh) / 2;
          }

          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
          canvas.toBlob(
            (blob) => {
              if (blob) {
                resolve(blob);
              } else {
                // Fallback to original file if WebP encoding is unsupported
                resolve(file);
              }
            },
            'image/webp',
            quality
          );
        } catch (err) {
          reject(err);
        }
      };

      img.onerror = (err) => {
        URL.revokeObjectURL(objUrl);
        reject(err);
      };

      img.src = objUrl;
    });
  }

  async saveDishImage(): Promise<void> {
    const name = this.dishNameInput().trim();
    const blob = this.optimizedBlob();
    const oldSlug = this.editingSlug() || undefined;
    const newSlug = this.liveSlugPreview();

    if (!newSlug || newSlug.length < 2) {
      this.toastService.show('Escribe un nombre válido para el platillo', 'error');
      return;
    }

    if (this.modalMode() === 'create' && !blob) {
      this.toastService.show('Selecciona una imagen nueva para guardar', 'error');
      return;
    }

    if (this.modalMode() === 'edit' && !blob && !this.hasSlugChanged()) {
      this.toastService.show('Cambia el nombre o selecciona una foto nueva', 'info');
      return;
    }

    this.isSaving.set(true);
    try {
      if (this.modalMode() === 'edit' && !blob && oldSlug) {
        await this.dishImageService.renameDishImage(oldSlug, name);
        this.toastService.show('Título actualizado en Cloudflare R2', 'success');
      } else if (blob) {
        const previousSlug = this.modalMode() === 'edit' && oldSlug && oldSlug !== newSlug ? oldSlug : undefined;
        await this.dishImageService.upsertDishImage(name, blob, newSlug, previousSlug);
        this.toastService.show(
          this.modalMode() === 'edit'
            ? previousSlug
              ? 'Título e imagen actualizados en Cloudflare R2'
              : 'Imagen actualizada en Cloudflare R2'
            : 'Platillo agregado al catálogo',
          'success'
        );
      }

      this.showModal.set(false);
      this.resetModalState();

      if (this.hasLoadedMissing()) {
        this.loadMissingDishes();
      }
    } catch (err: any) {
      this.toastService.show(
        err?.error?.message || 'Error al guardar los cambios en Cloudflare R2',
        'error'
      );
    } finally {
      this.isSaving.set(false);
    }
  }

  confirmDelete(entry: DishImageManifestEntry): void {
    this.deletingEntry.set(entry);
  }

  cancelDelete(): void {
    if (this.isDeleting()) return;
    this.deletingEntry.set(null);
  }

  async executeDelete(): Promise<void> {
    const entry = this.deletingEntry();
    if (!entry) return;

    this.isDeleting.set(true);
    try {
      await this.dishImageService.deleteDishImage(entry.slug);
      this.toastService.show('Platillo eliminado del catálogo', 'success');
      this.deletingEntry.set(null);
      if (this.hasLoadedMissing()) {
        this.loadMissingDishes();
      }
    } catch {
      this.toastService.show('No se pudo eliminar la imagen', 'error');
    } finally {
      this.isDeleting.set(false);
    }
  }

  openLinkModal(item: MissingDishItem): void {
    this.linkingDish.set(item);
    this.linkSearchQuery.set('');
  }

  closeLinkModal(): void {
    if (this.isLinking()) return;
    this.linkingDish.set(null);
    this.linkSearchQuery.set('');
  }

  async selectLinkTarget(entry: DishImageManifestEntry): Promise<void> {
    const target = this.linkingDish();
    if (!target || this.isLinking()) return;

    this.isLinking.set(true);
    try {
      await this.dishImageService.linkDishAlias(target.platillo, entry.slug);
      this.toastService.show(
        `Vinculado "${target.platillo}" → ${this.dishImageService.formatSlugLabel(entry.slug)}`,
        'success',
      );
      this.linkingDish.set(null);
      this.linkSearchQuery.set('');
      await this.loadMissingDishes();
    } catch (err: any) {
      this.toastService.show(
        err?.error?.message || 'No se pudo vincular el platillo',
        'error',
      );
    } finally {
      this.isLinking.set(false);
    }
  }

  async removeAlias(aliasSlug: string): Promise<void> {
    if (this.unlinkingAlias()) return;
    this.unlinkingAlias.set(aliasSlug);
    try {
      await this.dishImageService.unlinkDishAlias(aliasSlug);
      this.toastService.show('Vínculo eliminado', 'success');
      if (this.hasLoadedMissing()) {
        this.loadMissingDishes();
      }
    } catch {
      this.toastService.show('No se pudo eliminar el vínculo', 'error');
    } finally {
      this.unlinkingAlias.set(null);
    }
  }
}
