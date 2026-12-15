import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import {
  DishMatchIndex,
  buildDishMatchIndex,
  matchDishEntry,
  rankSimilarDishes,
  toDishSlug,
} from '@shared/utils/dish-matching';
import { environment } from '../../../environments/environment';
import { DISH_IMAGES_MANIFEST, DishImageManifestEntry } from '../data/dish-images-manifest';
import { DISH_ALIASES } from '../data/dish-aliases';

export interface DishImagesCatalogResponse {
  updatedAt: string;
  publicUrl: string;
  entries: DishImageManifestEntry[];
  aliases?: Record<string, string>;
}

export interface MissingDishItem {
  platillo: string;
  count: number;
  tiempos: string[];
  suggestedSlug: string;
  variants?: string[];
}

export interface MissingDishesResponse {
  menusAnalyzed: number;
  missing: MissingDishItem[];
}

@Injectable({
  providedIn: 'root',
})
export class DishImageService {
  private readonly http = inject(HttpClient);
  private readonly apiBase = `${(environment.apiUrl || '/api').replace(/\/+$/, '')}/dish-images`;

  private baseUrl = (environment.r2PublicUrl || '').replace(/\/+$/, '');
  private matchIndex: DishMatchIndex = buildDishMatchIndex(DISH_IMAGES_MANIFEST, {});
  private resolutionCache = new Map<string, string | null>();
  private hasSyncedLive = false;

  readonly entries = signal<readonly DishImageManifestEntry[]>(DISH_IMAGES_MANIFEST);
  readonly aliases = signal<Readonly<Record<string, string>>>({});
  readonly catalogVersion = signal<number>(0);

  constructor() {
    this.rebuildIndex(DISH_IMAGES_MANIFEST, {});
    // Silently hydrate live manifest + dynamic aliases from R2 via api-main
    this.refreshCatalog(false).catch(() => {});
  }

  private rebuildIndex(
    list: readonly DishImageManifestEntry[],
    aliases: Readonly<Record<string, string>>,
  ): void {
    this.matchIndex = buildDishMatchIndex(list, aliases);
    this.resolutionCache.clear();
    this.entries.set(list);
    this.aliases.set(aliases);
    this.catalogVersion.update((v) => v + 1);
  }

  private applyManifestResponse(manifest?: DishImagesCatalogResponse): void {
    if (!manifest) return;
    if (manifest.publicUrl) {
      this.baseUrl = manifest.publicUrl.replace(/\/+$/, '');
    }
    if (Array.isArray(manifest.entries)) {
      const aliases =
        manifest.aliases && typeof manifest.aliases === 'object' ? manifest.aliases : {};
      this.rebuildIndex(manifest.entries, aliases);
      this.hasSyncedLive = true;
    }
  }

  async refreshCatalog(force = false): Promise<readonly DishImageManifestEntry[]> {
    if (!force && this.hasSyncedLive) {
      return this.entries();
    }
    const url = force ? `${this.apiBase}?refresh=true` : this.apiBase;
    const response = await firstValueFrom(this.http.get<DishImagesCatalogResponse>(url));
    if (Array.isArray(response?.entries) && response.entries.length > 0) {
      this.applyManifestResponse(response);
    }
    return this.entries();
  }

  async upsertDishImage(
    name: string,
    file: Blob,
    slug?: string,
    previousSlug?: string,
  ): Promise<{ entry: DishImageManifestEntry; url: string }> {
    const formData = new FormData();
    formData.append('name', name.trim());
    if (slug) {
      formData.append('slug', slug);
    }
    if (previousSlug) {
      formData.append('previousSlug', previousSlug);
    }
    formData.append('file', file, `${this.toSlug(slug || name) || 'dish'}.webp`);

    const response = await firstValueFrom(
      this.http.post<{
        entry: DishImageManifestEntry;
        url: string;
        manifest: DishImagesCatalogResponse;
      }>(this.apiBase, formData),
    );

    this.applyManifestResponse(response?.manifest);
    return { entry: response.entry, url: response.url };
  }

  async renameDishImage(
    oldSlug: string,
    newName: string,
  ): Promise<{ entry: DishImageManifestEntry; url: string }> {
    const response = await firstValueFrom(
      this.http.patch<{
        entry: DishImageManifestEntry;
        url: string;
        manifest: DishImagesCatalogResponse;
      }>(`${this.apiBase}/${encodeURIComponent(oldSlug)}`, { name: newName.trim() }),
    );

    this.applyManifestResponse(response?.manifest);
    return { entry: response.entry, url: response.url };
  }

  async deleteDishImage(slug: string): Promise<void> {
    const response = await firstValueFrom(
      this.http.delete<{ deleted: string; manifest: DishImagesCatalogResponse }>(
        `${this.apiBase}/${encodeURIComponent(slug)}`,
      ),
    );
    this.applyManifestResponse(response?.manifest);
  }

  async linkDishAlias(
    dishName: string,
    targetSlug: string,
  ): Promise<{ aliasSlug: string; targetSlug: string }> {
    const response = await firstValueFrom(
      this.http.post<{
        aliasSlug: string;
        targetSlug: string;
        manifest: DishImagesCatalogResponse;
      }>(`${this.apiBase}/aliases`, { dishName: dishName.trim(), targetSlug }),
    );
    this.applyManifestResponse(response?.manifest);
    return { aliasSlug: response.aliasSlug, targetSlug: response.targetSlug };
  }

  async unlinkDishAlias(aliasSlug: string): Promise<void> {
    const response = await firstValueFrom(
      this.http.delete<{ removed: string; manifest: DishImagesCatalogResponse }>(
        `${this.apiBase}/aliases/${encodeURIComponent(aliasSlug)}`,
      ),
    );
    this.applyManifestResponse(response?.manifest);
  }

  getAliasesForSlug(slug: string): string[] {
    const currentAliases = this.aliases();
    return Object.entries(currentAliases)
      .filter(([, target]) => target === slug)
      .map(([aliasSlug]) => aliasSlug)
      .sort();
  }

  async getMissingDishes(): Promise<MissingDishesResponse> {
    return firstValueFrom(this.http.get<MissingDishesResponse>(`${this.apiBase}/missing`));
  }

  buildImageUrl(entry: DishImageManifestEntry): string {
    return `${this.baseUrl}/dishes/${entry.slug}.webp?v=${entry.hash}`;
  }

  toSlug(raw: string): string {
    return toDishSlug(raw);
  }

  formatSlugLabel(slug: string): string {
    if (!slug) return '';
    const spaced = slug.replace(/-/g, ' ');
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
  }

  /**
   * Finds exact or highly similar existing dishes to prevent accidental duplicates when creating.
   */
  findSimilarDishes(rawName: string): DishImageManifestEntry[] {
    return rankSimilarDishes(rawName, this.matchIndex, 3, 0.65);
  }

  /**
   * Returns top candidate existing images for linking a missing dish name without uploading a duplicate.
   */
  suggestLinkCandidates(rawName: string, limit = 12): DishImageManifestEntry[] {
    return rankSimilarDishes(rawName, this.matchIndex, limit, 0.22);
  }

  /**
   * Resolves a dish name to its Cloudflare R2 WebP image URL using the shared strict matcher
   * with dynamic R2 aliases and dish-type anchor guards.
   */
  resolveImageUrl(dishName: string | null | undefined): string | null {
    // Subscribe to catalogVersion so template bindings re-run if live manifest hydrates
    this.catalogVersion();

    if (!dishName || !this.baseUrl) return null;

    const cacheKey = dishName.trim().toLowerCase();
    if (!cacheKey) return null;

    if (this.resolutionCache.has(cacheKey)) {
      return this.resolutionCache.get(cacheKey) ?? null;
    }

    const matchedEntry = matchDishEntry(dishName, this.matchIndex, DISH_ALIASES);
    const url = matchedEntry ? this.buildImageUrl(matchedEntry) : null;

    this.resolutionCache.set(cacheKey, url);
    return url;
  }
}
