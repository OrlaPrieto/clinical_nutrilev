import { inject } from '@angular/core';
import { Router, CanActivateFn } from '@angular/router';
import { AuthService } from '../services/auth.service';

export const roleGuard = (allowedRoles: string[]): CanActivateFn => {
  return async () => {
    const authService = inject(AuthService);
    const router = inject(Router);

    await authService.ready; // Wait for Supabase to restore the session
    
    // If logged in but role is missing, wait for it
    if (authService.isLoggedIn() && !authService.userRole()) {
      await authService.waitForRole();
    }

    const role = authService.userRole();

    if (authService.isLoggedIn() && role && allowedRoles.includes(role)) {
      return true;
    }

    // Redirect to login if not authorized
    router.navigate(['/login']);
    return false;
  };
};
