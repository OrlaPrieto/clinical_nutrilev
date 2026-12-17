import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { signal } from '@angular/core';
import { roleGuard } from './role.guard';
import { AuthService } from '../services/auth.service';

describe('roleGuard', () => {
  let isLoggedInSignal = signal<boolean>(false);
  let userRoleSignal = signal<'admin' | 'patient' | null>(null);
  const mockRouter = { navigate: jest.fn() };
  const mockAuthService = {
    ready: Promise.resolve(),
    isLoggedIn: () => isLoggedInSignal(),
    userRole: () => userRoleSignal(),
    waitForRole: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    isLoggedInSignal = signal<boolean>(false);
    userRoleSignal = signal<'admin' | 'patient' | null>(null);

    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: mockAuthService },
        { provide: Router, useValue: mockRouter },
      ],
    });
  });

  const runGuard = (roles: string[]) =>
    TestBed.runInInjectionContext(() => roleGuard(roles)({} as any, {} as any));

  it('allows admin to access admin-only routes', async () => {
    isLoggedInSignal.set(true);
    userRoleSignal.set('admin');
    await expect(runGuard(['admin'])).resolves.toBe(true);
    expect(mockRouter.navigate).not.toHaveBeenCalled();
  });

  it('blocks patient from accessing admin routes and redirects to /login', async () => {
    isLoggedInSignal.set(true);
    userRoleSignal.set('patient');
    await expect(runGuard(['admin'])).resolves.toBe(false);
    expect(mockRouter.navigate).toHaveBeenCalledWith(['/login']);
  });

  it('allows patient to access patient portal route', async () => {
    isLoggedInSignal.set(true);
    userRoleSignal.set('patient');
    await expect(runGuard(['patient'])).resolves.toBe(true);
  });

  it('blocks unauthenticated users and redirects to /login', async () => {
    isLoggedInSignal.set(false);
    userRoleSignal.set(null);
    await expect(runGuard(['patient'])).resolves.toBe(false);
    expect(mockRouter.navigate).toHaveBeenCalledWith(['/login']);
  });
});
