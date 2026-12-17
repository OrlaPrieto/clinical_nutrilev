import { BadRequestException, ValidationPipe } from '@nestjs/common';
import * as webpush from 'web-push';
import { NotificationsService } from './notifications.service';
import { BroadcastPushDto } from './dto/broadcast-push.dto';

jest.mock('web-push', () => ({
  setVapidDetails: jest.fn(),
  sendNotification: jest.fn(),
}));

describe('NotificationsService & BroadcastPushDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: false,
    transform: true,
  });

  const mockDeleteEq = jest.fn().mockResolvedValue({ error: null });
  const mockSupabaseClient = {
    from: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    eq: jest.fn(),
    delete: jest.fn().mockReturnValue({ eq: mockDeleteEq }),
  };

  const mockSupabaseService = {
    getClient: jest.fn().mockReturnValue(mockSupabaseClient),
  };

  const mockConfigService = {
    get: jest.fn((key: string) => {
      if (key === 'VAPID_PUBLIC_KEY') return 'pub-key';
      if (key === 'VAPID_PRIVATE_KEY') return 'priv-key';
      return 'citas@nutrilevnutricion.com';
    }),
  };

  let service: NotificationsService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSupabaseClient.from.mockReturnValue(mockSupabaseClient);
    mockSupabaseClient.select.mockReturnValue(mockSupabaseClient);
    mockSupabaseClient.delete.mockReturnValue({ eq: mockDeleteEq });
    service = new NotificationsService(
      mockSupabaseService as any,
      mockConfigService as any,
    );
  });

  it('validates BroadcastPushDto and rejects invalid audience or empty title', async () => {
    const valid = await pipe.transform(
      {
        title: 'Nuevo recetario',
        body: 'Ya está disponible el recetario de temporada',
        audience: 'active',
      },
      { type: 'body', metatype: BroadcastPushDto },
    );
    expect(valid.title).toBe('Nuevo recetario');

    await expect(
      pipe.transform(
        { title: '', body: 'Texto', audience: 'invalid_audience' },
        { type: 'body', metatype: BroadcastPushDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('deletes expired 410 Gone subscriptions while still delivering to healthy devices', async () => {
    mockSupabaseClient.eq.mockResolvedValueOnce({
      data: [
        { id: 'sub-expired', endpoint: 'https://push/expired', subscription_json: { endpoint: 'https://push/expired' } },
        { id: 'sub-ok', endpoint: 'https://push/ok', subscription_json: { endpoint: 'https://push/ok' } },
      ],
      error: null,
    });

    (webpush.sendNotification as jest.Mock)
      .mockRejectedValueOnce({ statusCode: 410 })
      .mockResolvedValueOnce({ statusCode: 201 });

    await service.sendMenuPushNotification('ana@example.com', 'Ana');

    expect(webpush.sendNotification).toHaveBeenCalledTimes(2);
    expect(mockDeleteEq).toHaveBeenCalledWith('id', 'sub-expired');
    expect(mockDeleteEq).not.toHaveBeenCalledWith('id', 'sub-ok');
  });
});
