export interface DishImageCatalogEntry {
  readonly slug: string;
  readonly tokens: readonly string[];
  readonly hash: string;
}

export interface IndexedDishEntry {
  readonly entry: DishImageCatalogEntry;
  readonly tokenSet: ReadonlySet<string>;
  readonly anchors: ReadonlySet<string>;
}

export interface DishMatchIndex {
  readonly bySlug: ReadonlyMap<string, DishImageCatalogEntry>;
  readonly byCanonicalKey: ReadonlyMap<string, DishImageCatalogEntry>;
  readonly aliases: Readonly<Record<string, string>>;
  readonly indexedEntries: readonly IndexedDishEntry[];
}

export interface RawMissingDishInput {
  platillo: string;
  count: number;
  tiempos: string[];
  suggestedSlug: string;
}

export interface GroupedMissingDish extends RawMissingDishInput {
  variants: string[];
}

export const DISH_SPANISH_STOP_WORDS = new Set([
  'de', 'del', 'la', 'las', 'el', 'los', 'con', 'sin', 'en',
  'a', 'al', 'y', 'o', 'e', 'para', 'por', 'un', 'una', 'unos', 'unas',
  'tipo', 'estilo', 'natural', 'light', 'integral', 'fresco', 'fresca',
  'frescos', 'frescas', 'picado', 'picada', 'asado', 'asada', 'horno',
  'horneado', 'horneada', 'horneados', 'horneadas', 'fit', 'saludable',
  'saludables', 'griego', 'descremada', 'descremado', 'magra', 'magro',
  'pechuga', 'mixta', 'mixto', 'sencilla', 'sencillo',
  // Presentation & preparation modifiers that should not force separate photos
  'baston', 'bastones', 'rodaja', 'rodajas', 'rebanada', 'rebanadas',
  'cubo', 'cubos', 'cubitos', 'tira', 'tiras', 'tiritas',
  'rallado', 'rallada', 'deshebrado', 'deshebrada',
  'cocido', 'cocida', 'cocidos', 'cocidas', 'crudo', 'cruda', 'crudos', 'crudas',
  'hervido', 'hervida', 'vapor', 'plancha', 'salteado', 'salteada', 'salteadas',
  'congelado', 'congelada', 'congelados', 'congeladas', 'baby', 'ligero', 'ligera',
]);

export const DISH_TOKEN_SYNONYMS: Readonly<Record<string, string>> = {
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
  caldito: 'caldo',
  caldoso: 'caldo',
  caldosa: 'caldo',
  caldosas: 'caldo',
  sopita: 'sopa',
  huevito: 'huevo',
  huevitos: 'huevo',
  taquitos: 'taco',
  tostaditas: 'tostada',
  galletitas: 'galleta',
  jitomate: 'tomate',
  jitomates: 'tomate',
  bisteck: 'bistec',
  berries: 'mora',
};

export const DISH_TYPE_ANCHORS = new Set([
  'sandwich', 'tostada', 'taco', 'quesadilla', 'mollete', 'burrito', 'wrap',
  'pizzerola', 'hamburguesa', 'enchilada', 'chilaquil', 'flauta', 'licuado',
  'jugo', 'sopa', 'caldo', 'pozole', 'ceviche', 'ensalada', 'bowl', 'pasta',
  'codito', 'fideo', 'avena', 'cereal', 'yogurt', 'hot', 'omelette', 'pan',
  'toast', 'galleta', 'brownie', 'carlota', 'gelatina', 'picadillo',
  'albondiga', 'tinga', 'huevo', 'pescado', 'salmon',
]);

export const STANDALONE_CONTAINMENT_SLUGS = new Set([
  'quesadilla', 'cereal', 'picadillo', 'yogurt', 'lentejas', 'garbanzos',
]);

export const DISH_STRICT_SIMILARITY_THRESHOLD = 0.72;

export function normalizeDishPhrase(raw: string): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(
      /\b\d+(?:[.,/]\d+)?\s*(?:g|gr|grs|gramos?|kg|ml|l|lt|lts|oz|pza|pzas|piezas?|taza|tazas|cda|cdas|cdta|cdtas|cucharadas?|cucharaditas?|rebanadas?|reb|porciones?)?\b/g,
      ' ',
    )
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function toDishSlug(raw: string): string {
  return normalizeDishPhrase(raw).replace(/\s+/g, '-').slice(0, 100);
}

export function singularizeSpanishToken(token: string): string {
  if (token.length <= 4) return token;
  if (token.endsWith('ones')) return token.slice(0, -2);
  if (token.endsWith('oles')) return token.slice(0, -2);
  if (token.endsWith('iles')) return token.slice(0, -2);
  if (
    token.endsWith('s') &&
    !token.endsWith('ss') &&
    !token.endsWith('us') &&
    !token.endsWith('is') &&
    !token.endsWith('es')
  ) {
    return token.slice(0, -1);
  }
  if (token.endsWith('tes') || token.endsWith('des') || token.endsWith('res')) {
    return token.slice(0, -1);
  }
  return token;
}

export function tokenizeDishPhrase(normalizedPhrase: string): string[] {
  const rawTokens = normalizedPhrase.split(/\s+/).filter(Boolean);
  const expanded: string[] = [];

  for (const raw of rawTokens) {
    const mapped = DISH_TOKEN_SYNONYMS[raw] ?? raw;
    for (const part of mapped.split(/\s+/)) {
      if (part.length <= 1 || DISH_SPANISH_STOP_WORDS.has(part)) continue;
      expanded.push(singularizeSpanishToken(part));
    }
  }

  return expanded;
}

export function extractDishAnchors(tokenSet: ReadonlySet<string>): Set<string> {
  const found = new Set<string>();
  for (const token of tokenSet) {
    if (DISH_TYPE_ANCHORS.has(token)) {
      found.add(token === 'toast' ? 'pan' : token);
    }
  }
  return found;
}

export function isDishAnchorCompatible(
  queryHead: string,
  queryHeadIsAnchor: boolean,
  queryAnchors: ReadonlySet<string>,
  candidateAnchors: ReadonlySet<string>,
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

export function buildDishMatchIndex(
  entries: readonly DishImageCatalogEntry[],
  aliases: Readonly<Record<string, string>> = {},
): DishMatchIndex {
  const bySlug = new Map<string, DishImageCatalogEntry>();
  const byCanonicalKey = new Map<string, DishImageCatalogEntry>();
  const indexedEntries: IndexedDishEntry[] = [];

  for (const entry of entries) {
    bySlug.set(entry.slug, entry);
    const normalizedTokens = tokenizeDishPhrase(entry.slug.replace(/-/g, ' '));
    const tokenSet = new Set(normalizedTokens);
    const anchors = extractDishAnchors(tokenSet);
    const canonicalKey = Array.from(tokenSet).sort().join(' ');

    if (canonicalKey && !byCanonicalKey.has(canonicalKey)) {
      byCanonicalKey.set(canonicalKey, entry);
    }

    indexedEntries.push({ entry, tokenSet, anchors });
  }

  return { bySlug, byCanonicalKey, aliases, indexedEntries };
}

export function matchDishEntry(
  rawDishName: string,
  index: DishMatchIndex,
  staticAliases: Readonly<Record<string, string>> = {},
): DishImageCatalogEntry | null {
  const cleanedPhrase = normalizeDishPhrase(rawDishName);
  if (!cleanedPhrase) return null;

  // Level 1a: Direct slug match
  const directSlug = cleanedPhrase.replace(/\s+/g, '-');
  const directHit = index.bySlug.get(directSlug);
  if (directHit) return directHit;

  // Level 1b: Dynamic R2 alias match (by slug or normalized phrase)
  const dynamicAliasTarget = index.aliases[directSlug] || index.aliases[cleanedPhrase];
  if (dynamicAliasTarget) {
    const targetHit = index.bySlug.get(dynamicAliasTarget);
    if (targetHit) return targetHit;
  }

  // Level 2a: Static alias dictionary match on normalized phrase
  const staticAliasSlug = staticAliases[cleanedPhrase];
  if (staticAliasSlug) {
    const aliasHit = index.bySlug.get(staticAliasSlug);
    if (aliasHit) return aliasHit;
  }

  const queryTokens = tokenizeDishPhrase(cleanedPhrase);
  if (queryTokens.length === 0) return null;

  const queryTokenSet = new Set(queryTokens);
  const queryAnchors = extractDishAnchors(queryTokenSet);
  const queryHead = queryTokens[0];
  const queryHeadIsAnchor = DISH_TYPE_ANCHORS.has(queryHead);
  const canonicalKey = Array.from(queryTokenSet).sort().join(' ');

  // Level 1c: Exact normalized token-set match
  const canonicalHit = index.byCanonicalKey.get(canonicalKey);
  if (canonicalHit) return canonicalHit;

  // Level 2b: Alias dictionary match on stop-word-free phrase
  const compactPhrase = queryTokens.join(' ');
  const compactSlug = queryTokens.join('-');
  const compactDynamicTarget = index.aliases[compactSlug] || index.aliases[compactPhrase];
  if (compactDynamicTarget) {
    const hit = index.bySlug.get(compactDynamicTarget);
    if (hit) return hit;
  }
  const compactAliasSlug = staticAliases[compactPhrase];
  if (compactAliasSlug) {
    const aliasHit = index.bySlug.get(compactAliasSlug);
    if (aliasHit) return aliasHit;
  }

  // Level 3a: Anchored subset containment
  let bestContainment: DishImageCatalogEntry | null = null;
  let bestContainmentSize = 0;

  for (const candidate of index.indexedEntries) {
    if (!isDishAnchorCompatible(queryHead, queryHeadIsAnchor, queryAnchors, candidate.anchors)) {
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
  let bestEntry: DishImageCatalogEntry | null = null;
  let bestScore = 0;
  let bestOverlap = 0;

  for (const candidate of index.indexedEntries) {
    if (candidate.tokenSet.size === 0) continue;
    if (!isDishAnchorCompatible(queryHead, queryHeadIsAnchor, queryAnchors, candidate.anchors)) {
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
    if (diceScore < DISH_STRICT_SIMILARITY_THRESHOLD) continue;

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

export function rankSimilarDishes(
  rawName: string,
  index: DishMatchIndex,
  limit = 6,
  minDice = 0.35,
): DishImageCatalogEntry[] {
  const cleaned = normalizeDishPhrase(rawName);
  if (!cleaned || cleaned.length < 2) return [];

  const directSlug = cleaned.replace(/\s+/g, '-');
  const exact = index.bySlug.get(directSlug);

  const qTokens = tokenizeDishPhrase(cleaned);
  if (qTokens.length === 0) return exact ? [exact] : [];
  const qSet = new Set(qTokens);

  const scored: Array<{ entry: DishImageCatalogEntry; score: number }> = [];
  for (const cand of index.indexedEntries) {
    if (cand.tokenSet.size === 0) continue;
    let overlap = 0;
    for (const t of qSet) {
      if (cand.tokenSet.has(t)) overlap++;
    }
    if (overlap === 0) continue;
    const dice = (2 * overlap) / (qSet.size + cand.tokenSet.size);
    if (dice >= minDice) {
      scored.push({ entry: cand.entry, score: dice });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.entry.slug.length - b.entry.slug.length);
  const results = scored.slice(0, limit).map((s) => s.entry);

  if (exact && !results.some((r) => r.slug === exact.slug)) {
    return [exact, ...results.slice(0, limit - 1)];
  }
  return results;
}

/**
 * Clusters missing dishes that would be covered by a single uploaded photo
 * (same anchor compatibility & Dice >= 0.72 or canonical token equality),
 * preventing nutritionists from generating duplicate images for minor name variants.
 */
export function groupMissingDishes(items: readonly RawMissingDishInput[]): GroupedMissingDish[] {
  const prepared = items
    .map((item) => {
      const cleaned = normalizeDishPhrase(item.platillo);
      const tokens = tokenizeDishPhrase(cleaned);
      const tokenSet = new Set(tokens);
      const anchors = extractDishAnchors(tokenSet);
      const head = tokens[0] || '';
      return {
        item,
        tokens,
        tokenSet,
        anchors,
        head,
        headIsAnchor: DISH_TYPE_ANCHORS.has(head),
      };
    })
    // Prefer higher-frequency, then slightly richer (more tokens) names as cluster representative
    .sort(
      (a, b) =>
        b.item.count - a.item.count ||
        b.tokenSet.size - a.tokenSet.size ||
        a.item.platillo.localeCompare(b.item.platillo),
    );

  const clusters: Array<{
    rep: (typeof prepared)[number];
    count: number;
    tiempos: Set<string>;
    variants: string[];
  }> = [];

  for (const cand of prepared) {
    let matchedCluster: (typeof clusters)[number] | null = null;

    if (cand.tokenSet.size > 0) {
      for (const cluster of clusters) {
        const rep = cluster.rep;
        if (rep.tokenSet.size === 0) continue;

        const compatA = isDishAnchorCompatible(
          cand.head,
          cand.headIsAnchor,
          cand.anchors,
          rep.anchors,
        );
        const compatB = isDishAnchorCompatible(
          rep.head,
          rep.headIsAnchor,
          rep.anchors,
          cand.anchors,
        );
        if (!compatA || !compatB) continue;

        let overlap = 0;
        for (const t of cand.tokenSet) {
          if (rep.tokenSet.has(t)) overlap++;
        }
        if (overlap === 0) continue;

        const dice = (2 * overlap) / (cand.tokenSet.size + rep.tokenSet.size);
        if (dice >= DISH_STRICT_SIMILARITY_THRESHOLD) {
          matchedCluster = cluster;
          break;
        }
      }
    }

    if (matchedCluster) {
      matchedCluster.count += cand.item.count;
      for (const t of cand.item.tiempos) matchedCluster.tiempos.add(t);
      if (cand.item.platillo.toLowerCase() !== matchedCluster.rep.item.platillo.toLowerCase()) {
        matchedCluster.variants.push(cand.item.platillo);
      }
    } else {
      clusters.push({
        rep: cand,
        count: cand.item.count,
        tiempos: new Set(cand.item.tiempos),
        variants: [],
      });
    }
  }

  return clusters
    .map((c) => ({
      platillo: c.rep.item.platillo,
      count: c.count,
      tiempos: Array.from(c.tiempos),
      suggestedSlug: c.rep.item.suggestedSlug,
      variants: c.variants,
    }))
    .sort((a, b) => b.count - a.count || a.platillo.localeCompare(b.platillo));
}
