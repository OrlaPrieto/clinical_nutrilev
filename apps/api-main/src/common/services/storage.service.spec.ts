import { ConfigService } from '@nestjs/config';
import { StorageService } from './storage.service';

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

describe('StorageService - R2 dishes/ Prefix Protection', () => {
  let service: StorageService;

  const mockConfigService = {
    get: jest.fn((key: string) => {
      const map: Record<string, string> = {
        CLOUDFLARE_R2_ACCESS_KEY_ID: 'test-key',
        CLOUDFLARE_R2_SECRET_ACCESS_KEY: 'test-secret',
        CLOUDFLARE_R2_ENDPOINT: 'https://r2.example.com',
        CLOUDFLARE_R2_BUCKET_NAME: 'nutrilev-patient-menus',
      };
      return map[key];
    }),
  };

  const mockSupabaseService = {
    getClient: jest.fn().mockReturnValue(null),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new StorageService(
      mockConfigService as unknown as ConfigService,
      mockSupabaseService as any,
    );
  });

  it('scopes R2 listing strictly to Prefix="menu_" and never deletes dishes/ objects', async () => {
    mockS3Send
      .mockResolvedValueOnce({
        Contents: [
          { Key: 'menu_ana_example_com_123.pdf' },
          { Key: 'menu_other_example_com_999.pdf' },
          { Key: 'dishes/chilaquiles-con-pollo.webp' },
          { Key: 'dishes/manifest.json' },
        ],
        NextContinuationToken: undefined,
      })
      .mockResolvedValueOnce({});

    await service.deletePatientFiles('ana@example.com');

    expect(mockS3Send).toHaveBeenCalledTimes(2);
    const listCmd = mockS3Send.mock.calls[0][0];
    expect(listCmd.input.Prefix).toBe('menu_');

    const deleteCmd = mockS3Send.mock.calls[1][0];
    expect(deleteCmd.input.Delete.Objects).toEqual([
      { Key: 'menu_ana_example_com_123.pdf' },
    ]);
  });

  it('does nothing when email is empty', async () => {
    await service.deletePatientFiles('');
    expect(mockS3Send).not.toHaveBeenCalled();
  });
});
