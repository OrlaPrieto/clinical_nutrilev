import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { DishImageService } from './dish-image.service';

describe('DishImageService', () => {
  let service: DishImageService;

  const mockCatalogResponse = {
    updatedAt: '2026-12-17T00:00:00Z',
    publicUrl: 'https://cdn.nutrilev.test',
    entries: [
      {
        slug: 'mollete-de-pan-pita-con-frijoles-y-panela',
        tokens: ['mollete', 'pan', 'pita', 'frijol', 'panela'],
        hash: 'abc12345',
      },
      {
        slug: 'jicama-con-nueces',
        tokens: ['jicama', 'nuez'],
        hash: 'def67890',
      },
    ],
    aliases: {
      'desayuno-especial': 'mollete-de-pan-pita-con-frijoles-y-panela',
    },
  };

  const mockHttpClient = {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockHttpClient.get.mockReturnValue(of(mockCatalogResponse));

    TestBed.configureTestingModule({
      providers: [
        DishImageService,
        { provide: HttpClient, useValue: mockHttpClient },
      ],
    });

    service = TestBed.inject(DishImageService);
  });

  it('hydrates live R2 manifest and resolves direct & variant matches', async () => {
    await service.refreshCatalog(true);

    expect(service.resolveImageUrl('Mollete de pan pita con panela')).toBe(
      'https://cdn.nutrilev.test/dishes/mollete-de-pan-pita-con-frijoles-y-panela.webp?v=abc12345',
    );
    expect(service.resolveImageUrl('Jícama en bastones con nueces')).toBe(
      'https://cdn.nutrilev.test/dishes/jicama-con-nueces.webp?v=def67890',
    );
  });

  it('resolves dynamic R2 aliases loaded from manifest', async () => {
    await service.refreshCatalog(true);

    expect(service.resolveImageUrl('Desayuno especial')).toBe(
      'https://cdn.nutrilev.test/dishes/mollete-de-pan-pita-con-frijoles-y-panela.webp?v=abc12345',
    );
    expect(service.getAliasesForSlug('mollete-de-pan-pita-con-frijoles-y-panela')).toEqual([
      'desayuno-especial',
    ]);
  });

  it('links a new alias and immediately updates resolution cache', async () => {
    await service.refreshCatalog(true);
    mockHttpClient.post.mockReturnValue(
      of({
        aliasSlug: 'snack-favorito',
        targetSlug: 'jicama-con-nueces',
        manifest: {
          ...mockCatalogResponse,
          aliases: {
            ...mockCatalogResponse.aliases,
            'snack-favorito': 'jicama-con-nueces',
          },
        },
      }),
    );

    await service.linkDishAlias('Snack favorito', 'jicama-con-nueces');

    expect(service.resolveImageUrl('Snack favorito')).toBe(
      'https://cdn.nutrilev.test/dishes/jicama-con-nueces.webp?v=def67890',
    );
  });
});
