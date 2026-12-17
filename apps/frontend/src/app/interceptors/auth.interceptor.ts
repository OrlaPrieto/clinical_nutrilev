import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { AuthService } from '../services/auth.service';
import { environment } from '../../environments/environment';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  // Apply only to requests targeting our API (starting with /api or the base URL)
  const isApiRequest = req.url.startsWith('/api') || req.url.startsWith(environment.apiUrl);
  
  if (!isApiRequest) {
    return next(req);
  }

  // Retrieve the token cleanly from AuthService via Angular DI and its reactive signal
  const authService = inject(AuthService);
  const authToken = authService.accessToken;

  if (authToken) {
    const authReq = req.clone({
      setHeaders: {
        Authorization: `Bearer ${authToken}`
      }
    });
    return next(authReq);
  }

  return next(req);
};
