import { Routes } from '@angular/router';
import { roleGuard } from './guards/role.guard';

export const routes: Routes = [
  { 
    path: 'login', 
    loadComponent: () => import('./pages/login-page/login-page').then(c => c.LoginPage) 
  },
  { 
    path: 'dashboard', 
    loadComponent: () => import('./pages/patient-list/patient-list').then(c => c.PatientListPage), 
    canActivate: [roleGuard(['admin'])] 
  },
  { 
    path: 'portal', 
    loadComponent: () => import('./pages/portal-page/portal-page').then(c => c.PortalPage), 
    canActivate: [roleGuard(['patient'])] 
  },
  { 
    path: 'menu-automation', 
    loadComponent: () => import('./shared/components/organisms/menu-automation/menu-automation-organism').then(c => c.MenuAutomationOrganism), 
    canActivate: [roleGuard(['admin'])] 
  },
  { 
    path: 'analytics', 
    loadComponent: () => import('./pages/clinical-analytics/clinical-analytics').then(c => c.ClinicalAnalyticsPage), 
    canActivate: [roleGuard(['admin'])] 
  },
  { 
    path: 'notifications', 
    loadComponent: () => import('./pages/push-notifications/push-notifications').then(c => c.PushNotificationsPage), 
    canActivate: [roleGuard(['admin'])] 
  },
  { 
    path: 'dish-images', 
    loadComponent: () => import('./pages/dish-images/dish-images').then(c => c.DishImagesPage), 
    canActivate: [roleGuard(['admin'])] 
  },
  { path: '', redirectTo: '/login', pathMatch: 'full' },
  { path: '**', redirectTo: '/login' }
];
