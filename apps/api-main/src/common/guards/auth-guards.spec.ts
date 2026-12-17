import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { AdminGuard } from './admin.guard';
import { PatientAuthGuard } from './patient-auth.guard';

function createMockContext(req: Partial<any>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

describe('Auth Guards (AdminGuard & PatientAuthGuard)', () => {
  const mockAuthService = {
    verifyToken: jest.fn(),
    getRole: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('AdminGuard', () => {
    const guard = new AdminGuard(mockAuthService as any);

    it('rejects requests without Bearer token', async () => {
      const ctx = createMockContext({ headers: {} });
      await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
    });

    it('rejects non-admin users with UnauthorizedException', async () => {
      mockAuthService.verifyToken.mockResolvedValue({
        data: { user: { email: 'patient@example.com' } },
        error: null,
      });
      mockAuthService.getRole.mockResolvedValue({ role: 'patient' });

      const ctx = createMockContext({
        headers: { authorization: 'Bearer valid-token' },
      });
      await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
    });

    it('allows verified admin users', async () => {
      mockAuthService.verifyToken.mockResolvedValue({
        data: { user: { email: 'admin@nutrilev.com' } },
        error: null,
      });
      mockAuthService.getRole.mockResolvedValue({ role: 'admin' });

      const ctx = createMockContext({
        headers: { authorization: 'Bearer admin-token' },
      });
      await expect(guard.canActivate(ctx)).resolves.toBe(true);
    });
  });

  describe('PatientAuthGuard', () => {
    const guard = new PatientAuthGuard(mockAuthService as any);

    it('allows patients accessing their own email', async () => {
      mockAuthService.verifyToken.mockResolvedValue({
        data: { user: { email: 'patient@example.com' } },
        error: null,
      });
      mockAuthService.getRole.mockResolvedValue({ role: 'patient' });

      const req: any = {
        headers: { authorization: 'Bearer patient-token' },
        params: { email: 'PATIENT@example.com' },
        query: {},
        body: {},
        path: '/api/patients/PATIENT@example.com/progress',
      };
      await expect(guard.canActivate(createMockContext(req))).resolves.toBe(true);
      expect(req.authUser).toEqual({ email: 'patient@example.com', role: 'patient' });
    });

    it('blocks patients attempting to access another patient record (IDOR protection)', async () => {
      mockAuthService.verifyToken.mockResolvedValue({
        data: { user: { email: 'patientA@example.com' } },
        error: null,
      });
      mockAuthService.getRole.mockResolvedValue({ role: 'patient' });

      const req: any = {
        headers: { authorization: 'Bearer patient-token' },
        params: { email: 'victim@example.com' },
        query: {},
        body: {},
        path: '/api/patients/victim@example.com/progress',
      };
      await expect(guard.canActivate(createMockContext(req))).rejects.toThrow(ForbiddenException);
    });

    it('always allows admins to access any patient endpoint', async () => {
      mockAuthService.verifyToken.mockResolvedValue({
        data: { user: { email: 'admin@nutrilev.com' } },
        error: null,
      });
      mockAuthService.getRole.mockResolvedValue({ role: 'admin' });

      const req: any = {
        headers: { authorization: 'Bearer admin-token' },
        params: { email: 'any-patient@example.com' },
        query: {},
        body: {},
        path: '/api/patients/any-patient@example.com/progress',
      };
      await expect(guard.canActivate(createMockContext(req))).resolves.toBe(true);
    });
  });
});
