import {
  buildDishMatchIndex,
  groupMissingDishes,
  matchDishEntry,
  toDishSlug,
} from '../../../../libs/shared/src/utils/dish-matching';

describe('dish-matching shared rules', () => {
  const catalog = [
    { slug: 'mollete-de-pan-pita-con-frijoles-y-panela', tokens: ['mollete', 'pan', 'pita', 'frijol', 'panela'], hash: 'aaa11111' },
    { slug: 'jicama-con-nueces', tokens: ['jicama', 'nuez'], hash: 'bbb22222' },
    { slug: 'caldo-de-pollo', tokens: ['caldo', 'pollo'], hash: 'ccc33333' },
    { slug: 'cereal-corn-flakes-con-yogur-griego-y-almendras', tokens: ['cereal', 'corn', 'flake', 'yogurt', 'almendra'], hash: 'ddd44444' },
  ];

  it('matches minor ingredient/name variants automatically via Dice similarity', () => {
    const index = buildDishMatchIndex(catalog);
    const hit = matchDishEntry('Mollete de pan pita con panela', index);
    expect(hit?.slug).toBe('mollete-de-pan-pita-con-frijoles-y-panela');
  });

  it('ignores cut/presentation modifiers like bastones or cocida', () => {
    const index = buildDishMatchIndex(catalog);
    const hit = matchDishEntry('Jícama en bastones con nueces', index);
    expect(hit?.slug).toBe('jicama-con-nueces');
  });

  it('normalizes diminutives and synonyms (caldito -> caldo, yogur -> yogurt)', () => {
    const index = buildDishMatchIndex(catalog);
    expect(matchDishEntry('Caldito de pollo', index)?.slug).toBe('caldo-de-pollo');
    expect(matchDishEntry('Cereal Corn Flakes con yogurt y almendras', index)?.slug).toBe(
      'cereal-corn-flakes-con-yogur-griego-y-almendras',
    );
  });

  it('resolves dynamic R2 aliases even when names share zero tokens', () => {
    const index = buildDishMatchIndex(catalog, {
      'desayuno-especial-de-la-casa': 'mollete-de-pan-pita-con-frijoles-y-panela',
    });
    const hit = matchDishEntry('Desayuno especial de la casa', index);
    expect(hit?.slug).toBe('mollete-de-pan-pita-con-frijoles-y-panela');
  });

  it('groups near-duplicate missing dishes into a single representative with variants', () => {
    const grouped = groupMissingDishes([
      {
        platillo: 'Mollete de pan pita con frijoles y panela',
        count: 3,
        tiempos: ['Desayuno'],
        suggestedSlug: toDishSlug('Mollete de pan pita con frijoles y panela'),
      },
      {
        platillo: 'Mollete de pan pita con panela',
        count: 2,
        tiempos: ['Cena'],
        suggestedSlug: toDishSlug('Mollete de pan pita con panela'),
      },
      {
        platillo: 'Tacos de pescado',
        count: 1,
        tiempos: ['Comida'],
        suggestedSlug: toDishSlug('Tacos de pescado'),
      },
    ]);

    expect(grouped).toHaveLength(2);
    expect(grouped[0].platillo).toBe('Mollete de pan pita con frijoles y panela');
    expect(grouped[0].count).toBe(5);
    expect(grouped[0].variants).toEqual(['Mollete de pan pita con panela']);
    expect(grouped[0].tiempos).toEqual(expect.arrayContaining(['Desayuno', 'Cena']));
  });
});
