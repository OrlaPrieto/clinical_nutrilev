import { Test, TestingModule } from '@nestjs/testing';
import { PatientService } from './patient.service';
import { SupabaseService } from '../common/supabase.service';
import { PatientUpdate, PatientProgressInsert } from '@shared/index';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';

import { PatientRepository } from './patient.repository';
import { StorageService } from '../common/services/storage.service';
import { AiGatewayService } from '../common/services/ai-gateway.service';

describe('PatientService', () => {
  let service: PatientService;

  const mockSupabaseClient = {
    from: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    insert: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    upsert: jest.fn().mockResolvedValue({ error: null }),
    delete: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    ilike: jest.fn().mockReturnThis(),
    or: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    single: jest.fn(),
    maybeSingle: jest.fn(),
  };

  const mockSupabaseService = {
    getClient: jest.fn().mockReturnValue(mockSupabaseClient),
  };

  const mockHttpService = {
    post: jest.fn(),
    get: jest.fn(),
  };

  const mockConfigService = {
    get: jest.fn().mockReturnValue('http://localhost'),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockSupabaseClient.from.mockReturnValue(mockSupabaseClient);
    mockSupabaseClient.select.mockReturnValue(mockSupabaseClient);
    mockSupabaseClient.insert.mockReturnValue(mockSupabaseClient);
    mockSupabaseClient.update.mockReturnValue(mockSupabaseClient);
    mockSupabaseClient.upsert.mockResolvedValue({ error: null });
    mockSupabaseClient.delete.mockReturnValue(mockSupabaseClient);
    mockSupabaseClient.eq.mockReturnValue(mockSupabaseClient);
    mockSupabaseClient.ilike.mockReturnValue(mockSupabaseClient);
    mockSupabaseClient.or.mockReturnValue(mockSupabaseClient);
    mockSupabaseClient.order.mockReturnValue(mockSupabaseClient);
    mockSupabaseClient.maybeSingle.mockReturnValue(mockSupabaseClient);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PatientService,
        PatientRepository,
        StorageService,
        AiGatewayService,
        { provide: SupabaseService, useValue: mockSupabaseService },
        { provide: HttpService, useValue: mockHttpService },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    service = module.get<PatientService>(PatientService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findAll', () => {
    it('should return all patients ordered by name', async () => {
      const mockPatients = [{ nombre: 'Juan' }, { nombre: 'Pedro' }];
      mockSupabaseClient.order.mockResolvedValue({
        data: mockPatients,
        error: null,
      });

      const result = await service.findAll();
      expect(result).toEqual(mockPatients);
      expect(mockSupabaseClient.from).toHaveBeenCalledWith('patients');
      expect(mockSupabaseClient.select).toHaveBeenCalledWith('*');
      expect(mockSupabaseClient.order).toHaveBeenCalledWith('nombre');
    });

    it('should throw error if supabase returns error', async () => {
      mockSupabaseClient.order.mockResolvedValue({
        data: null,
        error: new Error('DB Error'),
      });
      await expect(service.findAll()).rejects.toThrow('DB Error');
    });
  });

  describe('findByEmail', () => {
    it('should return a single patient by email', async () => {
      const mockPatient = { email: 'test@test.com' };
      mockSupabaseClient.order.mockResolvedValueOnce({
        data: [mockPatient],
        error: null,
      });

      const result = await service.findByEmail('test@test.com');
      expect(result).toEqual(mockPatient);
      expect(mockSupabaseClient.ilike).toHaveBeenCalledWith(
        'email',
        'test@test.com',
      );
    });
  });

  describe('update', () => {
    it('should update a patient by ID (UUID)', async () => {
      const id = 'uuid-123';
      const updateData: PatientUpdate = { nombre: 'Updated Name' };
      const mockPatient = { id, ...updateData };

      mockSupabaseClient.select.mockResolvedValue({
        data: [mockPatient],
        error: null,
      });

      const result = await service.update(id, updateData);
      expect(result).toEqual(mockPatient);
      expect(mockSupabaseClient.update).toHaveBeenCalled();
      expect(mockSupabaseClient.eq).toHaveBeenCalledWith('id', id);
    });

    it('should update a patient by email', async () => {
      const email = 'test@test.com';
      const updateData: PatientUpdate = { nombre: 'Updated Name' };

      mockSupabaseClient.select.mockResolvedValueOnce({
        data: [{ email, ...updateData }],
        error: null,
      });

      await service.update(email, updateData);
      expect(mockSupabaseClient.ilike).toHaveBeenCalledWith('email', email);
    });

    it('should update push subscriptions when patient email changes', async () => {
      const id = 'uuid-123';
      const originalEmail = 'old@test.com';
      const newEmail = 'new@test.com';
      const updateData = {
        email: newEmail,
        originalEmail,
      };

      mockSupabaseClient.select.mockResolvedValue({
        data: [{ id, email: newEmail }],
        error: null,
      });

      await service.update(id, updateData);
      
      expect(mockSupabaseClient.from).toHaveBeenCalledWith('push_subscriptions');
      expect(mockSupabaseClient.update).toHaveBeenCalledWith({ email: newEmail });
      expect(mockSupabaseClient.eq).toHaveBeenCalledWith('email', originalEmail);
    });
  });

  describe('addProgress', () => {
    it('should add progress entry', async () => {
      const progressData: PatientProgressInsert = {
        patient_id: 'uuid-123',
        weight: 70,
      };
      mockSupabaseClient.single.mockResolvedValue({
        data: progressData,
        error: null,
      });

      const result = await service.addProgress(progressData);
      expect(result).toEqual(expect.objectContaining({
        patient_id: 'uuid-123',
        weight: 70,
        date: expect.any(String),
      }));
      expect(mockSupabaseClient.insert).toHaveBeenCalledWith(expect.objectContaining({
        patient_id: 'uuid-123',
        weight: '70',
        date: expect.stringMatching(/-06:00$/),
      }));
    });
  });

  describe('remove', () => {
    it('should delete a patient by email', async () => {
      mockSupabaseClient.eq.mockResolvedValueOnce({ error: null });

      const result = await service.remove('test@test.com');
      expect(result).toEqual({ success: true });
      expect(mockSupabaseClient.delete).toHaveBeenCalled();
      expect(mockSupabaseClient.eq).toHaveBeenCalledWith('email', 'test@test.com');
    });
  });

  describe('getShoppingList cache versioning', () => {
    it('regenerates legacy unversioned cached shopping_list arrays and persists versioned wrapper', async () => {
      const legacyArray = [
        { category: '🥦 VERDURAS Y HORTALIZAS', items: [{ icon: '🧅', name: 'Cebolla', amount: '1 pza', tip: '' }] },
      ];
      const freshCategories = [
        ...legacyArray,
        { category: '🥩 PROTEÍNAS Y CARNES', items: [{ icon: '🫘', name: 'Frijoles', amount: '1.5 tazas', tip: '' }] },
      ];

      mockSupabaseClient.maybeSingle.mockResolvedValueOnce({
        data: { shopping_list: legacyArray, parsed_menu: { secciones: [{ nombre: 'Lunes' }] } },
        error: null,
      });

      const aiGateway = (service as any).aiGatewayService as AiGatewayService;
      const aiSpy = jest.spyOn(aiGateway, 'getShoppingList').mockResolvedValueOnce(freshCategories);

      const res = await service.getShoppingList('https://example.com/menu.pdf');

      expect(aiSpy).toHaveBeenCalledTimes(1);
      expect(res).toEqual(freshCategories);
      expect(mockSupabaseClient.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          menu_url: 'https://example.com/menu.pdf',
          shopping_list: expect.objectContaining({
            version: '2.0',
            categories: freshCategories,
          }),
        }),
      );
    });

    it('returns unwrapped categories array on cache HIT for version 2.0 shopping_list', async () => {
      const v2Categories = [
        { category: '🥩 PROTEÍNAS Y CARNES', items: [{ icon: '🫘', name: 'Frijoles', amount: '1.5 tazas', tip: '' }] },
      ];

      mockSupabaseClient.maybeSingle.mockResolvedValueOnce({
        data: { shopping_list: { version: '2.0', categories: v2Categories }, parsed_menu: null },
        error: null,
      });

      const aiGateway = (service as any).aiGatewayService as AiGatewayService;
      const aiSpy = jest.spyOn(aiGateway, 'getShoppingList');

      const res = await service.getShoppingList('https://example.com/menu-v2.pdf');

      expect(aiSpy).not.toHaveBeenCalled();
      expect(res).toEqual(v2Categories);
    });
  });
});
