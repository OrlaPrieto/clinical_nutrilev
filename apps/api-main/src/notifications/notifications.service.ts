import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseService } from '../common/supabase.service';
import * as webpush from 'web-push';
import { BroadcastAudience, BroadcastPushDto } from './dto/broadcast-push.dto';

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

interface ResolvedRecipientGroup {
  email: string;
  nombre: string;
  firstName: string;
  isActive: boolean;
  hasValidMenu: boolean;
  lastUpdated: string | null;
  subscriptions: any[];
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly isVapidConfigured: boolean;

  constructor(
    private supabaseService: SupabaseService,
    private configService: ConfigService,
  ) {
    const vapidPublicKey = this.configService.get<string>('VAPID_PUBLIC_KEY');
    const vapidPrivateKey = this.configService.get<string>('VAPID_PRIVATE_KEY');
    const emailFrom = this.configService.get<string>('EMAIL_FROM') || 'citas@nutrilevnutricion.com';

    if (vapidPublicKey && vapidPrivateKey) {
      webpush.setVapidDetails(
        `mailto:${emailFrom}`,
        vapidPublicKey,
        vapidPrivateKey
      );
      this.isVapidConfigured = true;
      this.logger.log('VAPID keys loaded successfully for Web Push notifications.');
    } else {
      this.isVapidConfigured = false;
      this.logger.warn('VAPID keys are missing from environment. Push notifications are disabled.');
    }
  }

  async saveSubscription(email: string, subscription: any): Promise<boolean> {
    const cleanEmail = email.toLowerCase().trim();
    const supabase = this.supabaseService.getClient() as any;

    if (!subscription || !subscription.endpoint) {
      this.logger.warn(`[Push] Invalid subscription object received for ${cleanEmail}`);
      return false;
    }

    // Check if subscription already exists for this endpoint (device)
    const { data: existing, error: getError } = await supabase
      .from('push_subscriptions')
      .select('id')
      .eq('endpoint', subscription.endpoint);

    if (getError) {
      this.logger.error('Error fetching existing subscription:', getError);
      throw getError;
    }

    if (existing && existing.length > 0) {
      // Update existing subscription record with cleanEmail and latest subscription_json
      const { error: updateError } = await supabase
        .from('push_subscriptions')
        .update({
          email: cleanEmail,
          subscription_json: subscription,
          updated_at: new Date().toISOString()
        })
        .eq('id', existing[0].id);

      if (updateError) {
        this.logger.error('Error updating existing subscription:', updateError);
        throw updateError;
      }
      return true;
    }

    // Insert new subscription
    const { error: insertError } = await supabase
      .from('push_subscriptions')
      .insert({
        email: cleanEmail,
        endpoint: subscription.endpoint,
        subscription_json: subscription,
      });

    if (insertError) {
      this.logger.error('Error inserting subscription:', insertError);
      throw insertError;
    }

    return true;
  }

  async sendMenuPushNotification(email: string, patientName: string): Promise<void> {
    const cleanEmail = email.toLowerCase().trim();
    const supabase = this.supabaseService.getClient() as any;
    
    // Fetch all active subscriptions for this patient
    const { data: subs, error } = await supabase
      .from('push_subscriptions')
      .select('*')
      .eq('email', cleanEmail);

    if (error) {
      this.logger.error(`Error loading subscriptions for ${cleanEmail}:`, error);
      return;
    }

    if (!subs || subs.length === 0) {
      this.logger.log(`No active push subscriptions found for ${cleanEmail}`);
      return;
    }

    const payload = JSON.stringify({
      notification: {
        title: '🍏 ¡Tu menú está listo!',
        body: `Hola, ${patientName}. Tu nuevo menú clínico ha sido subido. ¡Échale un vistazo!`,
        icon: '/images/nutrition-icon.png',
        badge: '/images/nutrition-icon.png',
        data: {
          url: '/portal',
          onActionClick: {
            default: {
              operation: 'focusLastFocusedOrOpen',
              url: '/portal'
            }
          }
        }
      }
    });

    const pushOptions: webpush.RequestOptions = {
      TTL: 86400, // 24 hours
      urgency: 'high', // Immediate delivery on mobile sleep / Doze mode
    };

    const sendPromises = subs.map(async (subRecord: any) => {
      const sub = subRecord.subscription_json;
      try {
        await webpush.sendNotification(sub, payload, pushOptions);
      } catch (err: any) {
        // If the push service returns 410 (Gone) or 404, the subscription is dead
        if (err.statusCode === 410 || err.statusCode === 404) {
          this.logger.warn(`Subscription expired or gone (endpoint: ${subRecord.endpoint}). Deleting...`);
          await supabase
            .from('push_subscriptions')
            .delete()
            .eq('id', subRecord.id);
        } else {
          this.logger.error(`Error sending notification to endpoint ${subRecord.endpoint}:`, err);
        }
      }
    });

    await Promise.all(sendPromises);
  }

  async sendAppointmentReminderPushNotification(
    email: string,
    patientName: string,
    timeStr: string,
    eventId: string,
    targetDayStr: string = 'mañana',
  ): Promise<void> {
    const cleanEmail = email.toLowerCase().trim();
    const supabase = this.supabaseService.getClient() as any;

    // Fetch all active subscriptions for this patient
    const { data: subs, error } = await supabase
      .from('push_subscriptions')
      .select('*')
      .eq('email', cleanEmail);

    if (error) {
      this.logger.error(`Error loading subscriptions for ${cleanEmail}:`, error);
      return;
    }

    if (!subs || subs.length === 0) {
      this.logger.log(`No active push subscriptions found for ${cleanEmail}`);
      return;
    }

    const payload = JSON.stringify({
      notification: {
        title: '⏰ Confirmación de Cita',
        body: `Hola, ${patientName}. Recuerda que tienes una cita programada para ${targetDayStr} a las ${timeStr}.`,
        icon: '/images/nutrition-icon.png',
        badge: '/images/nutrition-icon.png',
        actions: [
          { action: 'confirm', title: 'Confirmar Cita' },
          { action: 'cancel', title: 'Cancelar' }
        ],
        data: {
          url: '/portal',
          onActionClick: {
            default: {
              operation: 'focusLastFocusedOrOpen',
              url: '/portal'
            },
            confirm: {
              operation: 'focusLastFocusedOrOpen',
              url: `/portal?action=confirm&id=${eventId}`
            },
            cancel: {
              operation: 'focusLastFocusedOrOpen',
              url: `/portal?action=cancel&id=${eventId}`
            }
          }
        },
      },
    });

    const pushOptions: webpush.RequestOptions = {
      TTL: 86400,
      urgency: 'high',
    };

    const sendPromises = subs.map(async (subRecord: any) => {
      const sub = subRecord.subscription_json;
      try {
        await webpush.sendNotification(sub, payload, pushOptions);
      } catch (err: any) {
        if (err.statusCode === 410 || err.statusCode === 404) {
          this.logger.warn(`Subscription expired or gone (endpoint: ${subRecord.endpoint}). Deleting...`);
          await supabase
            .from('push_subscriptions')
            .delete()
            .eq('id', subRecord.id);
        } else {
          this.logger.error(`Error sending notification to endpoint ${subRecord.endpoint}:`, err);
        }
      }
    });

    await Promise.all(sendPromises);
  }

  async sendAppointmentShortReminderPushNotification(
    email: string,
    patientName: string,
    timeStr: string,
    minutesRemaining: number,
  ): Promise<void> {
    const cleanEmail = email.toLowerCase().trim();
    const supabase = this.supabaseService.getClient() as any;

    const { data: subs, error } = await supabase
      .from('push_subscriptions')
      .select('*')
      .eq('email', cleanEmail);

    if (error) {
      this.logger.error(`Error loading subscriptions for ${cleanEmail}:`, error);
      return;
    }

    if (!subs || subs.length === 0) {
      this.logger.log(`No active push subscriptions found for ${cleanEmail}`);
      return;
    }

    const payload = JSON.stringify({
      notification: {
        title: '🔔 Tu cita está por comenzar',
        body: `¡Hola, ${patientName}! Recuerda que tu consulta inicia en ${minutesRemaining} minutos (a las ${timeStr}). ¡Te esperamos!`,
        icon: '/images/nutrition-icon.png',
        badge: '/images/nutrition-icon.png',
        data: {
          url: '/portal',
          onActionClick: {
            default: {
              operation: 'focusLastFocusedOrOpen',
              url: '/portal'
            }
          }
        },
      },
    });

    const pushOptions: webpush.RequestOptions = {
      TTL: 3600, // 1 hour TTL for short appointment reminder
      urgency: 'high',
    };

    const sendPromises = subs.map(async (subRecord: any) => {
      const sub = subRecord.subscription_json;
      try {
        await webpush.sendNotification(sub, payload, pushOptions);
      } catch (err: any) {
        if (err.statusCode === 410 || err.statusCode === 404) {
          this.logger.warn(`Subscription expired or gone (endpoint: ${subRecord.endpoint}). Deleting...`);
          await supabase
            .from('push_subscriptions')
            .delete()
            .eq('id', subRecord.id);
        } else {
          this.logger.error(`Error sending notification to endpoint ${subRecord.endpoint}:`, err);
        }
      }
    });

    await Promise.all(sendPromises);
  }

  /**
   * Cross-references push_subscriptions with patients to build normalized recipient groups.
   * Handles duplicate patient emails safely by picking the most recently updated record.
   */
  private async resolveSubscribedGroups(): Promise<ResolvedRecipientGroup[]> {
    const supabase = this.supabaseService.getClient() as any;

    const [subsRes, patientsRes] = await Promise.all([
      supabase
        .from('push_subscriptions')
        .select('id, email, endpoint, subscription_json, updated_at, created_at'),
      supabase
        .from('patients')
        .select(
          'email, nombre, dado_de_baja, acceso_portal, menu_url, menu_created_at, current_menus, plan_duration_days, ultima_actualizacion, fecha_hoy',
        ),
    ]);

    if (subsRes.error) {
      this.logger.error('[Broadcast] Error fetching push_subscriptions:', subsRes.error);
      throw subsRes.error;
    }

    if (patientsRes.error) {
      this.logger.error('[Broadcast] Error fetching patients:', patientsRes.error);
      throw patientsRes.error;
    }

    const subs: any[] = subsRes.data || [];
    const patients: any[] = patientsRes.data || [];

    // Deduplicate patients by normalized email (most recent record wins)
    const patientMap = new Map<string, any>();
    for (const p of patients) {
      if (!p?.email) continue;
      const key = String(p.email).toLowerCase().trim();
      const existing = patientMap.get(key);
      if (!existing) {
        patientMap.set(key, p);
      } else {
        const currTs = new Date(p.ultima_actualizacion || p.fecha_hoy || 0).getTime();
        const prevTs = new Date(existing.ultima_actualizacion || existing.fecha_hoy || 0).getTime();
        if (currTs >= prevTs) {
          patientMap.set(key, p);
        }
      }
    }

    // Group subscriptions by normalized email
    const subsByEmail = new Map<string, any[]>();
    for (const sub of subs) {
      if (!sub?.email || !sub?.subscription_json) continue;
      const key = String(sub.email).toLowerCase().trim();
      const list = subsByEmail.get(key) || [];
      list.push(sub);
      subsByEmail.set(key, list);
    }

    const now = Date.now();
    const groups: ResolvedRecipientGroup[] = [];

    for (const [email, emailSubs] of subsByEmail.entries()) {
      const patient = patientMap.get(email);
      const fullName = (patient?.nombre || '').trim();
      const firstName = fullName ? fullName.split(/\s+/)[0] : 'Paciente';

      const isActive = Boolean(patient && !patient.dado_de_baja && patient.acceso_portal);

      const primaryMenu =
        patient?.current_menus && Array.isArray(patient.current_menus) && patient.current_menus.length > 0
          ? patient.current_menus[0]
          : null;
      const menuUrl = primaryMenu?.url || patient?.menu_url;
      const menuDate = primaryMenu?.uploaded_at || patient?.menu_created_at;
      const durationLimit =
        patient?.plan_duration_days != null ? Number(patient.plan_duration_days) : 21;

      const isMenuNotExpired =
        Boolean(menuUrl) &&
        (!menuDate ||
          durationLimit >= 9999 ||
          (now - new Date(menuDate).getTime()) / 86400000 <= durationLimit);

      const hasValidMenu = Boolean(patient && !patient.dado_de_baja && isMenuNotExpired);

      let lastUpdated: string | null = null;
      for (const s of emailSubs) {
        const ts = s.updated_at || s.created_at || null;
        if (ts && (!lastUpdated || new Date(ts).getTime() > new Date(lastUpdated).getTime())) {
          lastUpdated = ts;
        }
      }

      groups.push({
        email,
        nombre: fullName || email,
        firstName,
        isActive,
        hasValidMenu,
        lastUpdated,
        subscriptions: emailSubs,
      });
    }

    groups.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
    return groups;
  }

  async getAudienceStats(): Promise<AudienceStatsResponse> {
    const groups = await this.resolveSubscribedGroups();

    let activePatients = 0;
    let activeDevices = 0;
    let validMenuPatients = 0;
    let validMenuDevices = 0;
    let allDevices = 0;

    const recipients: AudienceRecipient[] = groups.map((g) => {
      const deviceCount = g.subscriptions.length;
      allDevices += deviceCount;

      if (g.isActive) {
        activePatients++;
        activeDevices += deviceCount;
      }
      if (g.hasValidMenu) {
        validMenuPatients++;
        validMenuDevices += deviceCount;
      }

      return {
        email: g.email,
        nombre: g.nombre,
        deviceCount,
        isActive: g.isActive,
        hasValidMenu: g.hasValidMenu,
        lastUpdated: g.lastUpdated,
      };
    });

    return {
      active: { patients: activePatients, devices: activeDevices },
      withValidMenu: { patients: validMenuPatients, devices: validMenuDevices },
      all: { patients: groups.length, devices: allDevices },
      recipients,
    };
  }

  private filterGroupsByAudience(
    groups: ResolvedRecipientGroup[],
    audience: BroadcastAudience,
    selectedEmails?: string[],
  ): ResolvedRecipientGroup[] {
    switch (audience) {
      case 'active':
        return groups.filter((g) => g.isActive);
      case 'with_valid_menu':
        return groups.filter((g) => g.hasValidMenu);
      case 'selected': {
        const normalized = new Set(
          (selectedEmails || []).map((e) => String(e).toLowerCase().trim()).filter(Boolean),
        );
        return groups.filter((g) => normalized.has(g.email));
      }
      case 'all':
      default:
        return groups;
    }
  }

  private personalizeText(template: string, firstName: string): string {
    return template.replace(/\{\{\s*nombre\s*\}\}/gi, firstName);
  }

  private normalizeTargetUrl(rawUrl?: string): string {
    const trimmed = (rawUrl || '/portal').trim();
    if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
      return '/portal';
    }
    return trimmed;
  }

  async sendBroadcast(dto: BroadcastPushDto): Promise<BroadcastReport> {
    if (!this.isVapidConfigured) {
      throw new BadRequestException(
        'VAPID keys are not configured on the server. Push notifications are currently disabled.',
      );
    }

    const title = dto.title.trim();
    const body = dto.body.trim();
    if (!title || !body) {
      throw new BadRequestException('Title and message body are required.');
    }

    if (dto.audience === 'selected' && (!dto.selectedEmails || dto.selectedEmails.length === 0)) {
      throw new BadRequestException('Select at least one recipient when using manual selection.');
    }

    const targetUrl = this.normalizeTargetUrl(dto.targetUrl);
    const groups = await this.resolveSubscribedGroups();
    const targetGroups = this.filterGroupsByAudience(groups, dto.audience, dto.selectedEmails);

    const tasks: Array<{ subRecord: any; firstName: string }> = [];
    for (const group of targetGroups) {
      for (const subRecord of group.subscriptions) {
        tasks.push({ subRecord, firstName: group.firstName });
      }
    }

    const report: BroadcastReport = {
      totalPatients: targetGroups.length,
      totalDevices: tasks.length,
      delivered: 0,
      failed: 0,
      cleanedUp: 0,
    };

    if (tasks.length === 0) {
      return report;
    }

    const supabase = this.supabaseService.getClient() as any;
    const pushOptions: webpush.RequestOptions = {
      TTL: 86400,
      urgency: 'high',
    };

    const BATCH_SIZE = 12;
    const deadSubIds: string[] = [];

    for (let i = 0; i < tasks.length; i += BATCH_SIZE) {
      const batch = tasks.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async ({ subRecord, firstName }) => {
          const personalizedTitle = this.personalizeText(title, firstName);
          const personalizedBody = this.personalizeText(body, firstName);

          const payload = JSON.stringify({
            notification: {
              title: personalizedTitle,
              body: personalizedBody,
              icon: '/images/nutrition-icon.png',
              badge: '/images/nutrition-icon.png',
              data: {
                url: targetUrl,
                onActionClick: {
                  default: {
                    operation: 'focusLastFocusedOrOpen',
                    url: targetUrl,
                  },
                },
              },
            },
          });

          try {
            await webpush.sendNotification(subRecord.subscription_json, payload, pushOptions);
            report.delivered++;
          } catch (err: any) {
            report.failed++;
            if (err?.statusCode === 410 || err?.statusCode === 404) {
              deadSubIds.push(subRecord.id);
            } else {
              this.logger.error(
                `[Broadcast] Delivery error for endpoint ${subRecord.endpoint}:`,
                err?.message || err,
              );
            }
          }
        }),
      );
    }

    // Batch-delete expired/gone subscriptions
    if (deadSubIds.length > 0) {
      const { error: deleteError } = await supabase
        .from('push_subscriptions')
        .delete()
        .in('id', deadSubIds);

      if (deleteError) {
        this.logger.warn('[Broadcast] Failed to clean up expired subscriptions:', deleteError);
      } else {
        report.cleanedUp = deadSubIds.length;
        this.logger.log(`[Broadcast] Cleaned up ${deadSubIds.length} expired push subscriptions.`);
      }
    }

    // Best-effort audit log into optional push_broadcast_logs table
    await this.recordBroadcastLog({
      title,
      body,
      targetUrl,
      audience: dto.audience,
      report,
    });

    this.logger.log(
      `[Broadcast] Finished (audience=${dto.audience}): patients=${report.totalPatients}, devices=${report.totalDevices}, delivered=${report.delivered}, failed=${report.failed}, cleanedUp=${report.cleanedUp}`,
    );

    return report;
  }

  private async recordBroadcastLog(params: {
    title: string;
    body: string;
    targetUrl: string;
    audience: BroadcastAudience;
    report: BroadcastReport;
  }): Promise<void> {
    try {
      const supabase = this.supabaseService.getClient() as any;
      const { error } = await supabase.from('push_broadcast_logs').insert({
        title: params.title,
        body: params.body,
        target_url: params.targetUrl,
        audience: params.audience,
        total_patients: params.report.totalPatients,
        total_devices: params.report.totalDevices,
        delivered: params.report.delivered,
        failed: params.report.failed,
        cleaned_up: params.report.cleanedUp,
      });

      if (error) {
        // Silently skip if optional table is not yet created
        this.logger.debug(`[Broadcast] Could not write push_broadcast_logs: ${error.message}`);
      }
    } catch (err: any) {
      this.logger.debug(`[Broadcast] Optional history insert skipped: ${err?.message || err}`);
    }
  }

  async getBroadcastHistory(
    limit = 20,
  ): Promise<{ available: boolean; logs: BroadcastLogEntry[] }> {
    try {
      const supabase = this.supabaseService.getClient() as any;
      const { data, error } = await supabase
        .from('push_broadcast_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) {
        if (error.code === '42P01' || error.code === 'PGRST205') {
          return { available: false, logs: [] };
        }
        this.logger.warn('[Broadcast] Error fetching push_broadcast_logs:', error);
        return { available: false, logs: [] };
      }

      return { available: true, logs: data || [] };
    } catch {
      return { available: false, logs: [] };
    }
  }
}


