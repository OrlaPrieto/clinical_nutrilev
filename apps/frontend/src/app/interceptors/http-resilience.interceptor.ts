import { HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { AuthService } from '../services/auth.service';
import { ToastService } from '../shared/services/toast.service';
import { environment } from '../../environments/environment';
import { supabase } from '../supabase';
import { Router } from '@angular/router';
import { retry, timer, throwError, from } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';

const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Shared single-flight refresh lock to prevent concurrent 401 refresh storms
let refreshInFlight: Promise<string | null> | null = null;

function refreshAccessTokenOnce(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = supabase.auth
      .refreshSession()
      .then(({ data, error }) => {
        if (!error && data?.session?.access_token) {
          return data.session.access_token;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

export const httpResilienceInterceptor: HttpInterceptorFn = (req, next) => {
  const authService = inject(AuthService);
  const toastService = inject(ToastService);
  const router = inject(Router);

  const isIdempotent = IDEMPOTENT_METHODS.has(req.method.toUpperCase());

  return next(req).pipe(
    retry({
      count: isIdempotent ? 2 : 0,
      delay: (error: HttpErrorResponse, count: number) => {
        const transientErrors = [0, 429, 500, 502, 503, 504];
        if (!transientErrors.includes(error.status)) {
          return throwError(() => error);
        }

        if (error.status === 429) {
          toastService.show(
            'El servidor de IA está bajo alta demanda. Reintentando de forma automática...',
            undefined,
            3000
          );
        }

        console.warn(`Auth: Transient error ${error.status}. Retry attempt ${count}/2...`);
        return timer(count * 2500);
      }
    }),
    catchError((error: HttpErrorResponse) => {
      const isApiRequest = req.url.startsWith('/api') || req.url.startsWith(environment.apiUrl);

      if (error.status === 401 && isApiRequest) {
        const isLoginPage = router.url.includes('/login');

        if (authService.isLoggedIn() && !isLoginPage && !authService.isInitialLoading()) {
          console.warn('Auth: Unauthorized request detected (expired token). Attempting single-flight session refresh...');

          return from(refreshAccessTokenOnce()).pipe(
            switchMap((newToken) => {
              if (newToken) {
                const retriedReq = req.clone({
                  setHeaders: {
                    Authorization: `Bearer ${newToken}`
                  }
                });
                return next(retriedReq);
              }

              console.error('Auth: Silent session refresh failed. Logging out...');
              toastService.show('Tu sesión ha expirado. Por favor, inicia sesión de nuevo.', 'error', 4000);
              authService.logout();
              return throwError(() => error);
            }),
            catchError(() => {
              toastService.show('Tu sesión ha expirado. Por favor, inicia sesión de nuevo.', 'error', 4000);
              authService.logout();
              return throwError(() => error);
            })
          );
        }
      }
      return throwError(() => error);
    })
  );
};
