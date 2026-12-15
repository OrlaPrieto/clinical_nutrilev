import { ApplicationRef, Injectable, inject, signal } from '@angular/core';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { concat, interval } from 'rxjs';
import { first, filter } from 'rxjs/operators';
import { ToastService } from './toast.service';
import { APP_VERSION } from '../../version';

@Injectable({
  providedIn: 'root',
})
export class PwaUpdateService {
  private swUpdate = inject(SwUpdate);
  private appRef = inject(ApplicationRef);
  private toastService = inject(ToastService);

  private readonly JUST_UPDATED_KEY = 'nutrilev-just-updated';
  private readonly CHECK_COOLDOWN_MS = 3 * 60 * 1000; // 3 minutes between passive checks
  private lastCheckAt = 0;

  readonly currentVersion = APP_VERSION;
  readonly isServiceWorkerEnabled = this.swUpdate.isEnabled;

  // Persistent flag even if the floating banner is dismissed
  public updateAvailable = signal<boolean>(false);
  public showUpdateBanner = signal<boolean>(false);
  public isUpdating = signal<boolean>(false);
  public isChecking = signal<boolean>(false);

  constructor() {
    this.notifyIfJustUpdated();

    if (!this.swUpdate.isEnabled) {
      return;
    }

    // 1. Check on app stabilization and every 6 hours while open
    const appIsStable$ = this.appRef.isStable.pipe(first((isStable) => isStable === true));
    const everySixHours$ = interval(6 * 60 * 60 * 1000);
    concat(appIsStable$, everySixHours$).subscribe(() => {
      void this.checkForUpdate(false);
    });

    // 2. Check when user returns to the PWA from background or regains network
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void this.checkForUpdate(false);
        }
      });
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        void this.checkForUpdate(false);
      });
    }

    // 3. Listen for ready versions
    this.swUpdate.versionUpdates
      .pipe(filter((evt): evt is VersionReadyEvent => evt.type === 'VERSION_READY'))
      .subscribe((evt) => {
        console.log(`PWA: New version ready to be activated: ${evt.latestVersion.hash}`);
        this.updateAvailable.set(true);
        this.showUpdateBanner.set(true);
      });

    // 4. Listen for installation failures
    this.swUpdate.versionUpdates
      .pipe(filter((evt) => evt.type === 'VERSION_INSTALLATION_FAILED'))
      .subscribe((evt) => {
        console.warn('PWA: Version installation failed:', evt);
      });

    // 5. Auto-recover if the active app state becomes unrecoverable (e.g. broken lazy chunks after major deploy)
    this.swUpdate.unrecoverable.subscribe((event) => {
      console.error('PWA: Unrecoverable state detected:', event.reason);
      this.toastService.show('Actualizando Nutrilev para sincronizar cambios...', 'info');
      try {
        sessionStorage.setItem(this.JUST_UPDATED_KEY, '1');
      } catch {
        // Ignore storage errors
      }
      setTimeout(() => {
        window.location.reload();
      }, 1200);
    });
  }

  public async checkForUpdate(manual = false): Promise<boolean> {
    if (!this.swUpdate.isEnabled) {
      if (manual) {
        this.toastService.show(`Tienes la versión v${this.currentVersion}`, 'info');
      }
      return false;
    }

    const now = Date.now();
    if (!manual && now - this.lastCheckAt < this.CHECK_COOLDOWN_MS) {
      return false;
    }

    if (this.isChecking()) return false;
    this.lastCheckAt = now;

    if (manual) {
      this.isChecking.set(true);
    }

    try {
      const found = await this.swUpdate.checkForUpdate();
      if (found) {
        this.updateAvailable.set(true);
        this.showUpdateBanner.set(true);
      } else if (manual) {
        this.toastService.show(`Ya tienes la última versión (v${this.currentVersion})`, 'success');
      }
      return found;
    } catch (err) {
      console.error('PWA: Failed to check for updates:', err);
      if (manual) {
        this.toastService.show('No se pudo verificar actualizaciones. Revisa tu conexión.', 'error');
      }
      return false;
    } finally {
      if (manual) {
        this.isChecking.set(false);
      }
    }
  }

  public async activateUpdate() {
    if (this.isUpdating()) return;
    this.isUpdating.set(true);

    try {
      sessionStorage.setItem(this.JUST_UPDATED_KEY, '1');
    } catch {
      // Ignore storage errors
    }

    try {
      if (this.swUpdate.isEnabled) {
        await this.swUpdate.activateUpdate();
      }
    } catch (err) {
      console.warn('PWA: activateUpdate failed, reloading anyway:', err);
    }

    window.location.reload();
  }

  public dismissBanner() {
    if (this.isUpdating()) return;
    this.showUpdateBanner.set(false);
  }

  private notifyIfJustUpdated() {
    if (typeof sessionStorage === 'undefined') return;
    try {
      const justUpdated = sessionStorage.getItem(this.JUST_UPDATED_KEY);
      if (justUpdated) {
        sessionStorage.removeItem(this.JUST_UPDATED_KEY);
        setTimeout(() => {
          this.toastService.show(`¡Nutrilev actualizado a la v${this.currentVersion}!`, 'success');
        }, 700);
      }
    } catch {
      // Ignore storage errors
    }
  }
}
