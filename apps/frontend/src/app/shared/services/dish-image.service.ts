import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { DISH_IMAGES_MANIFEST, DishImageManifestEntry } from '../data/dish-images-manifest';
import { DISH_ALIASES } from '../data/dish-aliases';

export interface DishImagesCatalogResponse {
  updatedAt: string;
  publicUrl: string;
  entries: DishImageManifestEntry[];
}

export interface MissingDishItem {
  platillo: string;
  count: number;
  tiempos: string[];
  suggestedSlug: string;
}

export interface MissingDishesResponse {
  menusAnalyzed: number;
  missing: MissingDishItem[];
}

const SPANISH_STOP_WORDS = new Set([
  'de', 'del', 'la', 'las', 'el', 'los', 'con', 'sin', 'en',
  'a', 'al', 'y', 'o', 'e', 'para', 'por', 'un', 'una', 'unos', 'unas',
  'tipo', 'estilo', 'natural', 'light', 'integral', 'fresco', 'fresca',
  'frescos', 'frescas', 'picado', 'picada', 'asado', 'asada', 'horno',
  'horneado', 'horneada', 'horneados', 'horneadas', 'fit', 'saludable',
  'saludables', 'griego', 'descremada', 'descremado', 'magra', 'magro',
  'pechuga', 'mixta', 'mixto', 'sencilla', 'sencillo'
]);

const TOKEN_SYNONYMS: Readonly<Record<string, string>> = {
  yogur: 'yogurt',
  yoghurt: 'yogurt',
  smoothie: 'licuado',
  batido: 'licuado',
  emparedado: 'sandwich',
  omelet: 'omelette',
  hotcakes: 'hot cakes',
  pancakes: 'hot cakes',
  pancake: 'hot cakes',
  tostdas: 'tostadas',
  ranchu: 'ranch',
  com: 'con',
  vegetales: 'verdura',
  vegetal: 'verdura',
  verduras: 'verdura',
  tostado: 'toast',
};

const DISH_TYPE_ANCHORS = new Set([
  'sandwich', 'tostada', 'taco', 'quesadilla', 'mollete', 'burrito', 'wrap',
  'pizzerola', 'hamburguesa', 'enchilada', 'chilaquil', 'flauta', 'licuado',
  'jugo', 'sopa', 'caldo', 'pozole', 'ceviche', 'ensalada', 'bowl', 'pasta',
  'codito', 'fideo', 'avena', 'cereal', 'yogurt', 'hot', 'omelette', 'pan',
  'toast', 'galleta', 'brownie', 'carlota', 'gelatina', 'picadillo',
  'albondiga', 'tinga', 'huevo', 'pescado', 'salmon'
]);

const STANDALONE_CONTAINMENT_SLUGS = new Set([
  'quesadilla', 'cereal', 'picadillo', 'yogurt', 'lentejas', 'garbanzos'
]);

const STRICT_SIMILARITY_THRESHOLD = 0.72;

interface IndexedManifestEntry {
  readonly entry: DishImageManifestEntry;
  readonly tokenSet: ReadonlySet<string>;
  readonly anchors: ReadonlySet<string>;
}

@Injectable({
  providedIn: 'root'
})
export class DishImageService {
  private readonly http = inject(HttpClient);
  private readonly apiBase = `${(environment.apiUrl || '/api').replace(/\/+$/, '')}/dish-images`;

  private baseUrl = (environment.r2PublicUrl || '').replace(/\/+$/, '');
  private bySlug = new Map<string, DishImageManifestEntry>();
  private byCanonicalKey = new Map<string, DishImageManifestEntry>();
  private indexedEntries: IndexedManifestEntry[] = [];
  private resolutionCache = new Map<string, string | null>();
  private hasSyncedLive = false;

  readonly entries = signal<readonly DishImageManifestEntry[]>(DISH_IMAGES_MANIFEST);
  readonly catalogVersion = signal<number>(0);

  constructor() {
    this.rebuildIndex(DISH_IMAGES_MANIFEST);
    // Silently hydrate live manifest from R2 via api-main so newly uploaded photos appear without re-deploy
    this.refreshCatalog(false).catch(() => {});
  }

  private rebuildIndex(list: readonly DishImageManifestEntry[]): void {
    this.bySlug = new Map();
    this.byCanonicalKey = new Map();
    this.indexedEntries = [];
    this.resolutionCache.clear();

    for (const entry of list) {
      this.bySlug.set(entry.slug, entry);

      const normalizedTokens = this.tokenize(entry.slug.replace(/-/g, ' '));
      const tokenSet = new Set(normalizedTokens);
      const anchors = this.extractAnchors(tokenSet);
      const canonicalKey = Array.from(tokenSet).sort().join(' ');

      if (canonicalKey && !this.byCanonicalKey.has(canonicalKey)) {
        this.byCanonicalKey.set(canonicalKey, entry);
      }

      this.indexedEntries.push({ entry, tokenSet, anchors });
    }

    this.entries.set(list);
    this.catalogVersion.update((v) => v + 1);
  }

  async refreshCatalog(force = false): Promise<readonly DishImageManifestEntry[]> {
    if (!force && this.hasSyncedLive) {
      return this.entries();
    }
    const url = force ? `${this.apiBase}?refresh=true` : this.apiBase;
    const response = await firstValueFrom(this.http.get<DishImagesCatalogResponse>(url));
    if (response?.publicUrl) {
      this.baseUrl = response.publicUrl.replace(/\/+$/, '');
    }
    if (Array.isArray(response?.entries) && response.entries.length > 0) {
      this.rebuildIndex(response.entries);
      this.hasSyncedLive = true;
    }
    return this.entries();
  }

  async upsertDishImage(
    name: string,
    file: Blob,
    slug?: string,
    previousSlug?: string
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
      }>(this.apiBase, formData)
    );

    if (response?.manifest?.publicUrl) {
      this.baseUrl = response.manifest.publicUrl.replace(/\/+$/, '');
    }
    if (Array.isArray(response?.manifest?.entries)) {
      this.rebuildIndex(response.manifest.entries);
      this.hasSyncedLive = true;
    }
    return { entry: response.entry, url: response.url };
  }

  async renameDishImage(
    oldSlug: string,
    newName: string
  ): Promise<{ entry: DishImageManifestEntry; url: string }> {
    const response = await firstValueFrom(
      this.http.patch<{
        entry: DishImageManifestEntry;
        url: string;
        manifest: DishImagesCatalogResponse;
      }>(`${this.apiBase}/${encodeURIComponent(oldSlug)}`, { name: newName.trim() })
    );

    if (response?.manifest?.publicUrl) {
      this.baseUrl = response.manifest.publicUrl.replace(/\/+$/, '');
    }
    if (Array.isArray(response?.manifest?.entries)) {
      this.rebuildIndex(response.manifest.entries);
      this.hasSyncedLive = true;
    }
    return { entry: response.entry, url: response.url };
  }

  async deleteDishImage(slug: string): Promise<void> {
    const response = await firstValueFrom(
      this.http.delete<{ deleted: string; manifest: DishImagesCatalogResponse }>(
        `${this.apiBase}/${encodeURIComponent(slug)}`
      )
    );
    if (Array.isArray(response?.manifest?.entries)) {
      this.rebuildIndex(response.manifest.entries);
      this.hasSyncedLive = true;
    }
  }

  async getMissingDishes(): Promise<MissingDishesResponse> {
    return firstValueFrom(this.http.get<MissingDishesResponse>(`${this.apiBase}/missing`));
  }

  buildImageUrl(entry: DishImageManifestEntry): string {
    return `${this.baseUrl}/dishes/${entry.slug}.webp?v=${entry.hash}`;
  }

  toSlug(raw: string): string {
    return this.normalizePhrase(raw).replace(/\s+/g, '-').slice(0, 100);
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
    const cleaned = this.normalizePhrase(rawName);
    if (!cleaned || cleaned.length < 3) return [];

    const directSlug = cleaned.replace(/\s+/g, '-');
    const exact = this.bySlug.get(directSlug);
    if (exact) return [exact];

    const qTokens = this.tokenize(cleaned);
    if (qTokens.length === 0) return [];
    const qSet = new Set(qTokens);

    const scored: Array<{ entry: DishImageManifestEntry; score: number }> = [];
    for (const cand of this.indexedEntries) {
      if (cand.tokenSet.size === 0) continue;
      let overlap = 0;
      for (const t of qSet) {
        if (cand.tokenSet.has(t)) overlap++;
      }
      if (overlap === 0) continue;
      const dice = (2 * overlap) / (qSet.size + cand.tokenSet.size);
      if (dice >= 0.65) {
        scored.push({ entry: cand.entry, score: dice });
      }
    }

    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((s) => s.entry);
  }

  /**
   * Resolves a dish name to its Cloudflare R2 WebP image URL using a 3-level strict matcher
   * with dish-type anchor guards to prevent cross-category false positives.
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

    const matchedEntry = this.findBestMatch(dishName);
    const url = matchedEntry ? this.buildImageUrl(matchedEntry) : null;

    this.resolutionCache.set(cacheKey, url);
    return url;
  }

  private findBestMatch(rawDishName: string): DishImageManifestEntry | null {
    const cleanedPhrase = this.normalizePhrase(rawDishName);
    if (!cleanedPhrase) return null;

    // Level 1a: Direct slug match
    const directSlug = cleanedPhrase.replace(/\s+/g, '-');
    const directHit = this.bySlug.get(directSlug);
    if (directHit) return directHit;

    // Level 2a: Exact alias dictionary match on normalized phrase
    const aliasSlug = DISH_ALIASES[cleanedPhrase];
    if (aliasSlug) {
      const aliasHit = this.bySlug.get(aliasSlug);
      if (aliasHit) return aliasHit;
    }

    const queryTokens = this.tokenize(cleanedPhrase);
    if (queryTokens.length === 0) return null;

    const queryTokenSet = new Set(queryTokens);
    const queryAnchors = this.extractAnchors(queryTokenSet);
    const queryHead = queryTokens[0];
    const queryHeadIsAnchor = DISH_TYPE_ANCHORS.has(queryHead);
    const canonicalKey = Array.from(queryTokenSet).sort().join(' ');

    // Level 1b: Exact normalized token-set match
    const canonicalHit = this.byCanonicalKey.get(canonicalKey);
    if (canonicalHit) return canonicalHit;

    // Level 2b: Alias dictionary match on stop-word-free phrase
    const compactPhrase = queryTokens.join(' ');
    const compactAliasSlug = DISH_ALIASES[compactPhrase];
    if (compactAliasSlug) {
      const aliasHit = this.bySlug.get(compactAliasSlug);
      if (aliasHit) return aliasHit;
    }

    // Level 3a: Anchored subset containment
    let bestContainment: DishImageManifestEntry | null = null;
    let bestContainmentSize = 0;

    for (const candidate of this.indexedEntries) {
      if (!this.isAnchorCompatible(queryHead, queryHeadIsAnchor, queryAnchors, candidate.anchors)) {
        continue;
      }

      const candSize = candidate.tokenSet.size;
      if (candSize === 0) continue;
      if (candSize === 1 && !STANDALONE_CONTAINMENT_SLUGS.has(candidate.entry.slug)) continue;

      let allContained = true;
      for (const token of candidate.tokenSet) {
        if (!queryTokenSet.has(token)) {
          allContained = false;
          break;
        }
      }

      if (!allContained) continue;

      const isBetter =
        candSize > bestContainmentSize ||
        (candSize === bestContainmentSize &&
          bestContainment !== null &&
          candidate.entry.slug.length < bestContainment.slug.length);

      if (isBetter) {
        bestContainmentSize = candSize;
        bestContainment = candidate.entry;
      }
    }

    if (bestContainment) {
      return bestContainment;
    }

    // Level 3b: Anchor-guarded Dice/F1 token similarity with strict >= 0.72 threshold
    let bestEntry: DishImageManifestEntry | null = null;
    let bestScore = 0;
    let bestOverlap = 0;

    for (const candidate of this.indexedEntries) {
      if (candidate.tokenSet.size === 0) continue;
      if (!this.isAnchorCompatible(queryHead, queryHeadIsAnchor, queryAnchors, candidate.anchors)) {
        continue;
      }

      let overlap = 0;
      for (const token of queryTokenSet) {
        if (candidate.tokenSet.has(token)) {
          overlap++;
        }
      }

      if (overlap === 0) continue;

      const diceScore = (2 * overlap) / (queryTokenSet.size + candidate.tokenSet.size);
      if (diceScore < STRICT_SIMILARITY_THRESHOLD) continue;

      const isBetter =
        diceScore > bestScore ||
        (diceScore === bestScore && overlap > bestOverlap) ||
        (diceScore === bestScore &&
          overlap === bestOverlap &&
          bestEntry !== null &&
          candidate.entry.slug.length < bestEntry.slug.length);

      if (isBetter) {
        bestScore = diceScore;
        bestOverlap = overlap;
        bestEntry = candidate.entry;
      }
    }

    return bestEntry;
  }

  private extractAnchors(tokenSet: ReadonlySet<string>): Set<string> {
    const found = new Set<string>();
    for (const token of tokenSet) {
      if (DISH_TYPE_ANCHORS.has(token)) {
        found.add(token === 'toast' ? 'pan' : token);
      }
    }
    return found;
  }

  private isAnchorCompatible(
    queryHead: string,
    queryHeadIsAnchor: boolean,
    queryAnchors: ReadonlySet<string>,
    candidateAnchors: ReadonlySet<string>
  ): boolean {
    const normalizedHead = queryHead === 'toast' ? 'pan' : queryHead;
    if (queryHeadIsAnchor && !candidateAnchors.has(normalizedHead)) {
      return false;
    }
    for (const candAnchor of candidateAnchors) {
      if (!queryAnchors.has(candAnchor)) {
        return false;
      }
    }
    return true;
  }

  private normalizePhrase(raw: string): string {
    return raw
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\b\d+(?:[.,/]\d+)?\s*(?:g|gr|grs|gramos?|kg|ml|l|lt|lts|oz|pza|pzas|piezas?|taza|tazas|cda|cdas|cdta|cdtas|cucharadas?|cucharaditas?|rebanadas?|reb|porciones?)?\b/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private tokenize(normalizedPhrase: string): string[] {
    const rawTokens = normalizedPhrase.split(/\s+/).filter(Boolean);
    const expanded: string[] = [];

    for (const raw of rawTokens) {
      const mapped = TOKEN_SYNONYMS[raw] ?? raw;
      for (const part of mapped.split(/\s+/)) {
        if (part.length <= 1 || SPANISH_STOP_WORDS.has(part)) continue;
        expanded.push(this.singularize(part));
      }
    }

    return expanded;
  }

  private singularize(token: string): string {
    if (token.length <= 4) return token;
    if (token.endsWith('ones')) return token.slice(0, -2);
    if (token.endsWith('oles')) return token.slice(0, -2);
    if (token.endsWith('iles')) return token.slice(0, -2);
    if (token.endsWith('s') && !token.endsWith('ss') && !token.endsWith('us') && !token.endsWith('is') && !token.endsWith('es')) {
      return token.slice(0, -1);
    }
    if (token.endsWith('tes') || token.endsWith('des') || token.endsWith('res')) {
      return token.slice(0, -1);
    }
    return token;
  }
}
