import { Injectable, HttpException } from '@nestjs/common';
import { SupabaseService } from '../common/supabase.service';
import { StorageService } from '../common/services/storage.service';
import { AiGatewayService } from '../common/services/ai-gateway.service';
import { PatientRepository } from './patient.repository';
import {
  Patient,
  PatientProgress,
  PatientUpdate,
  PatientProgressInsert,
} from '@shared/index';
import { UpdateProgressDto } from './dto/update-progress.dto';

function getChihuahuaNowISO(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chihuahua',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  return `${map['year']}-${map['month']}-${map['day']}T${map['hour']}:${map['minute']}:${map['second']}-06:00`;
}

function normalizeChihuahuaDate(rawDate: unknown): string {
  if (!rawDate) return getChihuahuaNowISO();
  if (typeof rawDate === 'string') {
    const trimmed = rawDate.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return `${trimmed}T12:00:00-06:00`;
    }
    if (/^\d{4}-\d{2}-\d{2}T00:00:00/.test(trimmed)) {
      const datePart = trimmed.substring(0, 10);
      return `${datePart}T12:00:00-06:00`;
    }
    return trimmed;
  }
  return getChihuahuaNowISO();
}

@Injectable()
export class PatientService {
  constructor(
    private readonly patientRepository: PatientRepository,
    private readonly storageService: StorageService,
    private readonly aiGatewayService: AiGatewayService,
    private readonly supabaseService: SupabaseService,
  ) {}

  async findAll(): Promise<Patient[]> {
    const patients = await this.patientRepository.findAll();
    try {
      const supabase = this.supabaseService.getClient() as any;
      const loginMap = new Map<string, string>();

      // 1. Fetch real Supabase Auth users to get official last_sign_in_at timestamps
      const { data: authData } = await supabase.auth.admin.listUsers();
      if (authData && authData.users) {
        authData.users.forEach((u: any) => {
          if (u.email && u.last_sign_in_at) {
            loginMap.set(u.email.toLowerCase(), u.last_sign_in_at);
          }
        });
      }

      // 2. Fetch push_subscriptions as secondary fallback/supplement
      const { data: subs } = await supabase
        .from('push_subscriptions')
        .select('email, updated_at');
        
      if (subs && subs.length > 0) {
        subs.forEach((s: any) => {
          if (s.email && s.updated_at) {
            const email = s.email.toLowerCase();
            const existingTime = loginMap.get(email);
            if (!existingTime || new Date(s.updated_at) > new Date(existingTime)) {
              loginMap.set(email, s.updated_at);
            }
          }
        });
      }

      // 3. Attach exact login timestamps to patients
      patients.forEach((p: any) => {
        const cleanEmail = p.email?.toLowerCase();
        if (cleanEmail && loginMap.has(cleanEmail)) {
          p.ultimo_login = loginMap.get(cleanEmail);
        }
      });
    } catch (e) {
      console.warn('[PatientService] Suppressed error in Supabase Auth login timestamp sync:', e);
    }
    return patients;
  }

  async findByEmail(email: string): Promise<Patient> {
    return this.patientRepository.findByEmail(email);
  }

  async update(
    id: string,
    updateData: PatientUpdate & { action?: string; originalEmail?: string },
  ): Promise<Patient> {
    const { action, originalEmail, id: _id, ultimo_login: _ultimo_login, ...cleanData } = updateData;

    const emailChanged =
      originalEmail &&
      cleanData.email &&
      originalEmail.toLowerCase() !== cleanData.email.toLowerCase();

    if (cleanData.email) {
      cleanData.email = cleanData.email.toLowerCase();
    }

    const updated = await this.patientRepository.update(id, {
      ...cleanData,
      ultima_actualizacion: new Date().toISOString(),
    } as any);

    if (emailChanged && cleanData.email) {
      try {
        await (this.supabaseService.getClient() as any)
          .from('push_subscriptions')
          .update({ email: cleanData.email })
          .eq('email', originalEmail.toLowerCase());
      } catch (err) {
        console.error('Failed to update push subscriptions on email change:', err);
      }
    }

    return updated;
  }

  async getProgress(patientEmailOrId: string): Promise<PatientProgress[]> {
    let patientId = patientEmailOrId;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(patientEmailOrId) || patientEmailOrId.startsWith('uuid-');
    if (!isUuid) {
      const patient = await this.findByEmail(patientEmailOrId);
      if (!patient) return [];
      patientId = patient.id;
    }

    const records = await this.patientRepository.getProgress(patientId);
    return (records || []).map((r) => ({
      ...r,
      date: normalizeChihuahuaDate(r.date),
    }));
  }

  async addProgress(
    progressData: PatientProgressInsert,
  ): Promise<PatientProgress> {
    const formattedData = { ...progressData } as Record<string, unknown>;

    Object.keys(formattedData).forEach((key) => {
      const value = formattedData[key];
      if (typeof value === 'number') {
        formattedData[key] = value.toString();
      }
    });

    formattedData.date = normalizeChihuahuaDate(formattedData.date);

    const created = await this.patientRepository.addProgress(formattedData as any);

    return {
      ...created,
      date: normalizeChihuahuaDate(created.date),
    };
  }

  async updateProgress(
    id: string,
    progressData: UpdateProgressDto,
  ): Promise<PatientProgress> {
    const formattedData = { ...progressData } as Record<string, unknown>;

    delete formattedData.id;
    delete formattedData.created_at;

    Object.keys(formattedData).forEach((key) => {
      const value = formattedData[key];
      if (typeof value === 'number') {
        formattedData[key] = value.toString();
      }
    });

    if (formattedData.date) {
      formattedData.date = normalizeChihuahuaDate(formattedData.date);
    }

    const updated = await this.patientRepository.updateProgress(id, formattedData as any);
    return {
      ...updated,
      date: normalizeChihuahuaDate(updated.date),
    };
  }

  async removeProgress(id: string): Promise<{ success: boolean }> {
    await this.patientRepository.removeProgress(id);
    return { success: true };
  }

  async remove(identifier: string): Promise<{ success: boolean }> {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier) || identifier.startsWith('uuid-');
    let email = identifier;
    
    if (isUuid) {
      const patient = await this.patientRepository.findById(identifier);
      email = patient.email;
    }

    if (email) {
      await this.storageService.deletePatientFiles(email);
    }

    await this.patientRepository.remove(identifier);
    return { success: true };
  }

  private readonly inFlightMenuParses = new Map<string, Promise<any>>();
  private readonly inFlightShoppingLists = new Map<string, Promise<any>>();

  async getShoppingList(
    menuUrl: string,
    clientIp?: string,
    forceRefresh?: boolean,
  ): Promise<any> {
    const cleanMenuUrl = menuUrl.split('?')[0];

    if (!forceRefresh && this.inFlightShoppingLists.has(cleanMenuUrl)) {
      console.log(`[ShoppingList] Deduplicating in-flight request for menu URL: ${cleanMenuUrl}`);
      return this.inFlightShoppingLists.get(cleanMenuUrl);
    }

    const taskPromise = (async () => {
      try {
        const client: any = this.supabaseService.getClient();
        const { data: cached } = await client
          .from('ai_menu_cache')
          .select('shopping_list, parsed_menu')
          .eq('menu_url', cleanMenuUrl)
          .maybeSingle() as any;

        if (!forceRefresh && cached && cached.shopping_list) {
          console.log(`[ShoppingList] Cache HIT for menu URL: ${cleanMenuUrl}`);
          return cached.shopping_list;
        }

        const cachedParsedMenu = !forceRefresh && cached?.parsed_menu ? cached.parsed_menu : undefined;
        if (forceRefresh) {
          console.log(`[ShoppingList] Force refresh requested for menu URL: ${cleanMenuUrl}`);
        } else if (cachedParsedMenu) {
          console.log(`[ShoppingList] Cache MISS on shopping_list, reusing cached parsed_menu for: ${cleanMenuUrl}`);
        } else {
          console.log(`[ShoppingList] Cache MISS. Generating shopping list via AI for menu URL: ${cleanMenuUrl}...`);
        }

        const result = await this.aiGatewayService.getShoppingList(menuUrl, clientIp, cachedParsedMenu);

        if (result && !result.error) {
          console.log(`[ShoppingList] Successfully generated shopping list via AI for menu URL: ${cleanMenuUrl}`);
          const upsertPayload: Record<string, any> = {
            menu_url: cleanMenuUrl,
            shopping_list: result,
          };
          if (cached?.parsed_menu && !forceRefresh) {
            upsertPayload.parsed_menu = cached.parsed_menu;
          }
          await client.from('ai_menu_cache').upsert(upsertPayload);
        }
        return result;
      } finally {
        this.inFlightShoppingLists.delete(cleanMenuUrl);
      }
    })();

    this.inFlightShoppingLists.set(cleanMenuUrl, taskPromise);
    return taskPromise;
  }

  async getParsedMenu(menuUrl: string, clientIp?: string, forceRefresh?: boolean): Promise<any> {
    const cleanMenuUrl = menuUrl.split('?')[0];

    if (!forceRefresh && this.inFlightMenuParses.has(cleanMenuUrl)) {
      console.log(`[ParsedMenu] Deduplicating in-flight parse request for menu URL: ${cleanMenuUrl}`);
      return this.inFlightMenuParses.get(cleanMenuUrl);
    }

    const taskPromise = (async () => {
      try {
        const client: any = this.supabaseService.getClient();
        
        let existingShoppingList: any = undefined;
        if (!forceRefresh) {
          const { data: cached } = await client
            .from('ai_menu_cache')
            .select('parsed_menu, shopping_list')
            .eq('menu_url', cleanMenuUrl)
            .maybeSingle() as any;

          if (cached?.shopping_list) {
            existingShoppingList = cached.shopping_list;
          }

          if (cached && cached.parsed_menu && cached.parsed_menu.parser_version === '2.1') {
            console.log(`[ParsedMenu] Cache HIT (v2.1) for menu URL: ${cleanMenuUrl}`);
            return cached.parsed_menu;
          } else if (cached && cached.parsed_menu) {
            console.log(`[ParsedMenu] Stale parser_version (${cached.parsed_menu.parser_version || 'legacy'}). Re-parsing: ${cleanMenuUrl}`);
          }
        } else {
          console.log(`[ParsedMenu] Force refresh requested. Invalidating cache for: ${cleanMenuUrl}`);
          await client.from('ai_menu_cache').delete().eq('menu_url', cleanMenuUrl);
        }

        console.log(`[ParsedMenu] Parsing menu document via AI for menu URL: ${cleanMenuUrl}...`);
        const result = await this.aiGatewayService.getParsedMenu(menuUrl, clientIp);

        if (result && !result.error) {
          console.log(`[ParsedMenu] Successfully parsed clinical menu via AI for menu URL: ${cleanMenuUrl}`);
          const upsertPayload: Record<string, any> = {
            menu_url: cleanMenuUrl,
            parsed_menu: result,
          };
          if (existingShoppingList && !forceRefresh) {
            upsertPayload.shopping_list = existingShoppingList;
          }
          await client.from('ai_menu_cache').upsert(upsertPayload);
        }
        return result;
      } finally {
        this.inFlightMenuParses.delete(cleanMenuUrl);
      }
    })();

    this.inFlightMenuParses.set(cleanMenuUrl, taskPromise);
    return taskPromise;
  }

  async getCopilotSuggestion(patientEmailOrId: string): Promise<any> {
    const client: any = this.supabaseService.getClient();
    let patientId = patientEmailOrId;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(patientEmailOrId) || patientEmailOrId.startsWith('uuid-');
    
    if (!isUuid) {
      const patient = await this.findByEmail(patientEmailOrId);
      if (!patient) return null;
      patientId = patient.id;
    }

    const cacheKey = `copilot_${patientId}`;
    const { data: cached } = await client
      .from('ai_menu_cache')
      .select('parsed_menu, created_at')
      .eq('menu_url', cacheKey)
      .maybeSingle() as any;

    if (cached && cached.parsed_menu) {
      return {
        ...cached.parsed_menu,
        created_at: cached.created_at,
      };
    }

    return null;
  }

  async saveCopilotSuggestion(patientEmailOrId: string, suggestionData: any): Promise<void> {
    const client: any = this.supabaseService.getClient();
    let patientId = patientEmailOrId;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(patientEmailOrId) || patientEmailOrId.startsWith('uuid-');
    
    if (!isUuid) {
      const patient = await this.findByEmail(patientEmailOrId);
      if (!patient) return;
      patientId = patient.id;
    }

    const cacheKey = `copilot_${patientId}`;
    await client.from('ai_menu_cache').upsert({
      menu_url: cacheKey,
      parsed_menu: suggestionData,
      created_at: new Date().toISOString(),
    });
  }

  async triggerAutoCopilotSuggestion(patientId: string): Promise<void> {
    try {
      const patient = await this.patientRepository.findById(patientId);
      if (!patient) return;

      const progress = await this.patientRepository.getProgress(patientId);
      const latestProgress = progress.length > 0 ? progress[0] : null;
      const prevProgress = progress.length > 1 ? progress[1] : null;
      const prevMenu = patient.menu_url || (patient.current_menus && patient.current_menus.length > 0 ? patient.current_menus[0].name : '') || '';

      console.log(`[MenuCopilot] Auto-generating suggestion in background for patient: ${patient.nombre} (${patientId})`);

      const response = await this.aiGatewayService.suggestMenuCopilot({
        patient_context: patient,
        prev_progress: prevProgress,
        latest_progress: latestProgress,
        previous_menu_summary: prevMenu,
        calories: 1800,
        extra_notes: '',
        menu_format: 'auto',
      });

      if (response && response.success && response.data) {
        await this.saveCopilotSuggestion(patientId, response.data);
        console.log(`[MenuCopilot] Auto-suggestion successfully precalculated and stored in DB for ${patient.nombre}`);
      }
    } catch (err: any) {
      console.warn(`[MenuCopilot] Error in triggerAutoCopilotSuggestion: ${err?.message || err}`);
    }
  }

  async cleanupOldStorageFiles(): Promise<{ deletedCount: number }> {
    return this.storageService.cleanupOldStorageFiles();
  }

  async uploadMenuPdf(file: any, email: string, fileName: string): Promise<{ url: string }> {
    const result = await this.storageService.uploadMenuPdf(file, email, fileName);
    if (result && result.url) {
      console.log(`[PdfUpload] Pre-parsing menu & shopping list in background for: ${result.url}`);
      // Pre-calentar caché en segundo plano de forma encadenada (primero menú, luego lista de súper)
      (async () => {
        try {
          await this.getParsedMenu(result.url, undefined, true);
          await this.getShoppingList(result.url);
        } catch (err) {
          console.error(`[PdfUpload] Background pre-parsing error for ${result.url}:`, err);
        }
      })();
    }
    return result;
  }

  async getGlucoseLogs(patientEmail: string): Promise<any[]> {
    return this.patientRepository.getGlucoseLogs(patientEmail);
  }

  async addGlucoseLog(logData: any): Promise<any> {
    return this.patientRepository.addGlucoseLog(logData);
  }

  async deleteGlucoseLog(id: string, patientEmail: string): Promise<boolean> {
    return this.patientRepository.deleteGlucoseLog(id, patientEmail);
  }
}
