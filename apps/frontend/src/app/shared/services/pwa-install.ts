import { Injectable, signal } from '@angular/core';

@Injectable({
  providedIn: 'root'
})
export class PwaInstallService {
  private deferredPrompt: any = null;
  public showInstallBanner = signal(false);

  public isIos = false;

  constructor() {
    window.addEventListener('beforeinstallprompt', (e) => {
      // Prevent Chrome's mini native prompt so we can show our custom banner instead.
      e.preventDefault();
      this.deferredPrompt = e;
      this.showInstallBanner.set(true);
    });

    // Detect iOS Safari to show manual instructions (since it does not support beforeinstallprompt)
    if (typeof window !== 'undefined' && window.navigator) {
      const isStandalone = window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone === true;
      const userAgent = window.navigator.userAgent.toLowerCase();
      this.isIos = /iphone|ipad|ipod/.test(userAgent);

      // On iOS, if the app is NOT already installed (standalone), show the banner after 3 seconds
      if (this.isIos && !isStandalone) {
        setTimeout(() => {
          this.showInstallBanner.set(true);
        }, 3000);
      }
    }
  }

  installApp() {
    if (this.deferredPrompt) {
      this.deferredPrompt.prompt();
      this.deferredPrompt.userChoice.then((choiceResult: any) => {
        if (choiceResult.outcome === 'accepted') {
          console.log('User accepted the install prompt');
        } else {
          console.log('User dismissed the install prompt');
        }
        this.deferredPrompt = null;
        this.showInstallBanner.set(false);
      });
    }
  }

  dismissBanner() {
    this.showInstallBanner.set(false);
  }
}
