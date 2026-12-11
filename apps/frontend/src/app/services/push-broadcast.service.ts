import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';

export type BroadcastAudience = 'active' | 'with_valid_menu' | 'all' | 'selected';

export interface AudienceRecipient {
  email: string;
  nombre: string;
  deviceCount: number;
  isActive: boolean;
  hasValidMenu: boolean;
  lastUpdated: string | null;
}

export interface AudienceStatsResponse {
  active: { patients: number; devices: number };
  withValidMenu: { patients: number; devices: number };
  all: { patients: number; devices: number };
  recipients: AudienceRecipient[];
}

export interface BroadcastPayload {
  title: string;
  body: string;
  targetUrl: string;
  audience: BroadcastAudience;
  selectedEmails?: string[];
}

export interface BroadcastReport {
  totalPatients: number;
  totalDevices: number;
  delivered: number;
  failed: number;
  cleanedUp: number;
}

export interface BroadcastLogEntry {
  id: string;
  title: string;
  body: string;
  target_url: string;
  audience: BroadcastAudience;
  total_patients: number;
  total_devices: number;
  delivered: number;
  failed: number;
  cleaned_up: number;
  created_at: string;
}

export interface BroadcastHistoryResponse {
  available: boolean;
  logs: BroadcastLogEntry[];
}

@Injectable({
  providedIn: 'root',
})
export class PushBroadcastService {
  private readonly apiUrl = `${environment.apiUrl}/notifications`;
  private http = inject(HttpClient);
  private authService = inject(AuthService);

  async getAudienceStats(): Promise<AudienceStatsResponse> {
    if (this.authService.isDevMode()) {
      return {
        active: { patients: 2, devices: 3 },
        withValidMenu: { patients: 1, devices: 2 },
        all: { patients: 3, devices: 4 },
        recipients: [
          {
            email: 'maria.lopez@example.com',
            nombre: 'María López',
            deviceCount: 2,
            isActive: true,
            hasValidMenu: true,
            lastUpdated: new Date().toISOString(),
          },
          {
            email: 'carlos.ruiz@example.com',
            nombre: 'Carlos Ruiz',
            deviceCount: 1,
            isActive: true,
            hasValidMenu: false,
            lastUpdated: new Date().toISOString(),
          },
          {
            email: 'ana.torres@example.com',
            nombre: 'Ana Torres',
            deviceCount: 1,
            isActive: false,
            hasValidMenu: false,
            lastUpdated: new Date().toISOString(),
          },
        ],
      };
    }

    return firstValueFrom(this.http.get<AudienceStatsResponse>(`${this.apiUrl}/audience-stats`));
  }

  async sendBroadcast(payload: BroadcastPayload): Promise<BroadcastReport> {
    if (this.authService.isDevMode()) {
      return {
        totalPatients: 2,
        totalDevices: 3,
        delivered: 3,
        failed: 0,
        cleanedUp: 0,
      };
    }

    return firstValueFrom(this.http.post<BroadcastReport>(`${this.apiUrl}/broadcast`, payload));
  }

  async getHistory(limit = 20): Promise<BroadcastHistoryResponse> {
    if (this.authService.isDevMode()) {
      return { available: true, logs: [] };
    }

    return firstValueFrom(
      this.http.get<BroadcastHistoryResponse>(`${this.apiUrl}/history?limit=${limit}`),
    );
  }
}
