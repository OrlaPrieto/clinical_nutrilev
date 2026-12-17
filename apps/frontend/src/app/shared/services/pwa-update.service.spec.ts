import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { PwaUpdateService } from './pwa-update.service';
import { ToastService } from './toast.service';
import { AuthService } from '../../services/auth.service';
import { ADMIN_VERSION, APP_VERSION, PATIENT_VERSION } from '../../version';

describe('PwaUpdateService (Dual-Channel Versioning)', () => {
  let service: PwaUpdateService;
  let versionUpdates$: Subject<VersionEvent>;
  let unrecoverable$: Subject<any>;
  let userRoleSignal = signal<'admin' | 'patient' | null>(null);

  const mockToastService = {
    show: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    versionUpdates$ = new Subject<VersionEvent>();
    unrecoverable$ = new Subject<any>();
    userRoleSignal = signal<'admin' | 'patient' | null>(null);

    TestBed.configureTestingModule({
      providers: [
        PwaUpdateService,
        {
          provide: SwUpdate,
          useValue: {
            isEnabled: true,
            versionUpdates: versionUpdates$.asObservable(),
            unrecoverable: unrecoverable$.asObservable(),
            checkForUpdate: jest.fn().mockResolvedValue(false),
            activateUpdate: jest.fn().mockResolvedValue(true),
          },
        },
        { provide: ToastService, useValue: mockToastService },
        {
          provide: AuthService,
          useValue: { userRole: userRoleSignal },
        },
      ],
    });

    service = TestBed.inject(PwaUpdateService);
  });

  it('displays APP_VERSION on login, PATIENT_VERSION for patients, and ADMIN_VERSION for admins', () => {
    expect(service.currentVersion()).toBe(APP_VERSION);
    userRoleSignal.set('patient');
    expect(service.currentVersion()).toBe(PATIENT_VERSION);
    userRoleSignal.set('admin');
    expect(service.currentVersion()).toBe(ADMIN_VERSION);
  });

  it('does NOT show update banner on unauthenticated Login screen when admin version bumps', () => {
    userRoleSignal.set(null);
    versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'old', appData: { patientVersion: '2.0.7', adminVersion: '2.2.0' } },
      latestVersion: { hash: 'new', appData: { patientVersion: '2.0.7', adminVersion: '2.2.1' } },
    });
    TestBed.flushEffects();

    expect(service.updateAvailable()).toBe(false);
    expect(service.showUpdateBanner()).toBe(false);
  });

  it('does NOT notify patients when only adminVersion changed', () => {
    userRoleSignal.set('patient');
    versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'old', appData: { patientVersion: '2.0.7', adminVersion: '2.2.0' } },
      latestVersion: { hash: 'new', appData: { patientVersion: '2.0.7', adminVersion: '2.2.1' } },
    });
    TestBed.flushEffects();

    expect(service.updateAvailable()).toBe(false);
    expect(service.showUpdateBanner()).toBe(false);
  });

  it('notifies admins when adminVersion changed', () => {
    userRoleSignal.set('admin');
    versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'old', appData: { patientVersion: '2.0.7', adminVersion: '2.2.0' } },
      latestVersion: { hash: 'new', appData: { patientVersion: '2.0.7', adminVersion: '2.2.1' } },
    });
    TestBed.flushEffects();

    expect(service.updateAvailable()).toBe(true);
    expect(service.showUpdateBanner()).toBe(true);
  });

  it('notifies patients when patientVersion changed', () => {
    userRoleSignal.set('patient');
    versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'old', appData: { patientVersion: '2.0.7', adminVersion: '2.2.0' } },
      latestVersion: { hash: 'new', appData: { patientVersion: '2.0.8', adminVersion: '2.2.0' } },
    });
    TestBed.flushEffects();

    expect(service.updateAvailable()).toBe(true);
    expect(service.showUpdateBanner()).toBe(true);
  });
});
