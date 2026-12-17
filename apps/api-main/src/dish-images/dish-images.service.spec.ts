import { ConfigService } from '@nestjs/config';
import { DishImagesService } from './dish-images.service';

const mockS3Send = jest.fn();

jest.mock('@aws-sdk/client-s3', () => {
  const actual = jest.requireActual('@aws-sdk/client-s3');
  return {
    ...actual,
    S3Client: jest.fn().mockImplementation(() => ({
      send: mockS3Send,
    })),
  };
});

function makeManifestBody(entries: any[], aliases: Record<string, string> = {}) {
  return {
    Body: {
      transformToString: async () =>
        JSON.stringify({
          updatedAt: '2026-12-17T00:00:00Z',
          entries,
          aliases,
        }),
    },
  };
}

describe('DishImagesService - Manifest & Dynamic Aliases', () => {
  let service: DishImagesService;

  const mockConfigService = {
    get: jest.fn((key: string) => {
      const map: Record<string, string> = {
        CLOUDFLARE_R2_ACCESS_KEY_ID: 'key',
        CLOUDFLARE_R2_SECRET_ACCESS_KEY: 'secret',
        CLOUDFLARE_R2_ENDPOINT: 'https://r2.example.com',
        CLOUDFLARE_R2_BUCKET_NAME: 'nutrilev-patient-menus',
        CLOUDFLARE_R2_PUBLIC_URL: 'https://cdn.nutrilev.test',
      };
      return map[key];
    }),
  };

  const mockSupabaseService = {
    getClient: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new DishImagesService(
      mockConfigService as unknown as ConfigService,
      mockSupabaseService as any,
    );
  });

  it('links a dynamic alias to an existing catalog image and persists to R2 manifest', async () => {
    const entries = [
      { slug: 'mollete-con-frijoles', tokens: ['mollete', 'frijol'], hash: 'aaa11111' },
    ];
    mockS3Send
      .mockResolvedValueOnce(makeManifestBody(entries, {})) // getManifest(true)
      .mockResolvedValueOnce({}); // saveManifest PutObject

    const res = await service.linkDishAlias('Mollete especial', 'mollete-con-frijoles');

    expect(res.aliasSlug).toBe('mollete-especial');
    expect(res.targetSlug).toBe('mollete-con-frijoles');
    expect(res.manifest.aliases).toEqual({
      'mollete-especial': 'mollete-con-frijoles',
    });
  });

  it('repoints existing aliases when renaming a dish image', async () => {
    const entries = [
      { slug: 'mollete-viejo', tokens: ['mollete', 'viejo'], hash: 'aaa11111' },
    ];
    const aliases = { 'desayuno-1': 'mollete-viejo' };

    mockS3Send
      .mockResolvedValueOnce(makeManifestBody(entries, aliases)) // initial getManifest
      .mockResolvedValueOnce({}) // CopyObject
      .mockResolvedValueOnce({}) // DeleteObject
      .mockResolvedValueOnce(makeManifestBody(entries, aliases)) // lock getManifest
      .mockResolvedValueOnce({}); // saveManifest

    const res = await service.renameDishImage('mollete-viejo', 'Mollete Nuevo');

    expect(res.entry.slug).toBe('mollete-nuevo');
    expect(res.manifest.aliases).toEqual({ 'desayuno-1': 'mollete-nuevo' });
  });

  it('prunes orphaned aliases when deleting a dish image', async () => {
    const entries = [
      { slug: 'mollete-viejo', tokens: ['mollete', 'viejo'], hash: 'aaa11111' },
      { slug: 'avena-con-manzana', tokens: ['avena', 'manzana'], hash: 'bbb22222' },
    ];
    const aliases = {
      'desayuno-1': 'mollete-viejo',
      'desayuno-2': 'avena-con-manzana',
    };

    mockS3Send
      .mockResolvedValueOnce({}) // DeleteObject
      .mockResolvedValueOnce(makeManifestBody(entries, aliases)) // getManifest
      .mockResolvedValueOnce({}); // saveManifest

    const res = await service.deleteDishImage('mollete-viejo');

    expect(res.deleted).toBe('mollete-viejo');
    expect(res.manifest.aliases).toEqual({ 'desayuno-2': 'avena-con-manzana' });
  });
});
