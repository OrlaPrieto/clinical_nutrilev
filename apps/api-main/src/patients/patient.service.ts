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
  cleanMetricNumber,
  evaluateGoalProgress,
  filterPodiumCandidates,
  isValidBodyFatPct,
  validatePatientPhysiology,
  METRICS_RULES,
  ClinicalGoalType,
} from '@shared/index';
import { UpdateProgressDto } from './dto/update-progress.dto';
import { computeConsultationStatsFromProgress } from './consultation-stats.util';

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

      // 1. Fetch real Supabase Auth users (paginated) to get official last_sign_in_at timestamps
      let page = 1;
      const perPage = 1000;
      while (true) {
        const { data: authData } = await supabase.auth.admin.listUsers({ page, perPage });
        const users = authData?.users || [];
        for (const u of users) {
          if (u.email && u.last_sign_in_at) {
            loginMap.set(u.email.toLowerCase(), u.last_sign_in_at);
          }
        }
        if (users.length < perPage) break;
        page++;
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
    updateData: PatientUpdate & {
      action?: string;
      originalEmail?: string;
      autoriza_compartir_resultados?: boolean | null;
      fecha_consentimiento_resultados?: string | null;
      alcance_consentimiento_resultados?: string | null;
      consentimiento_fecha?: string | null;
      consentimiento_alcance?: string | null;
    },
  ): Promise<Patient> {
    const {
      action,
      originalEmail,
      id: _id,
      ultimo_login: _ultimo_login,
      autoriza_compartir_resultados: _autoriza,
      fecha_consentimiento_resultados: _fechaConsent,
      alcance_consentimiento_resultados: _alcanceConsent,
      consentimiento_fecha: _consentDate,
      consentimiento_alcance: _consentScope,
      ...cleanData
    } = updateData;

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

  private isShoppingListCorrupted(list: any): boolean {
    if (!Array.isArray(list) || list.length === 0) return true;
    const hasError = list.some((cat: any) => String(cat?.category || '').includes('ERROR'));
    if (hasError) return true;
    const meatCat = list.find((cat: any) => String(cat?.category || '').includes('PROTEÍNAS'));
    if (meatCat && Array.isArray(meatCat.items)) {
      const produceRegex = /\b(manzana|naranja|fresas?|berries|guayaba|pera|papaya|piña|pl[aá]tano|pepino|lechuga|espinaca|zanahoria|br[oó]coli)\b/i;
      const hasMisclassifiedProduce = meatCat.items.some((item: any) =>
        item?.icon === '🍗' && produceRegex.test(String(item?.name || '')),
      );
      if (hasMisclassifiedProduce) return true;
    }
    return false;
  }

  private readonly SHOPPING_LIST_CACHE_VERSION = '2.0';

  private extractValidCachedShoppingList(raw: any): any[] | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return null;
    }
    if (raw.version !== this.SHOPPING_LIST_CACHE_VERSION || !Array.isArray(raw.categories)) {
      return null;
    }
    if (this.isShoppingListCorrupted(raw.categories)) {
      return null;
    }
    return raw.categories;
  }

  async getMenuCacheStatus(menuUrl: string): Promise<{ hasParsedMenu: boolean; hasShoppingList: boolean }> {
    if (!menuUrl) return { hasParsedMenu: false, hasShoppingList: false };
    const cleanMenuUrl = menuUrl.split('?')[0];
    const client: any = this.supabaseService.getClient();
    const { data: cached } = await client
      .from('ai_menu_cache')
      .select('parsed_menu, shopping_list')
      .eq('menu_url', cleanMenuUrl)
      .maybeSingle() as any;

    const hasParsedMenu = Boolean(
      cached?.parsed_menu &&
      Array.isArray(cached.parsed_menu.secciones) &&
      cached.parsed_menu.secciones.length > 0,
    );
    const hasShoppingList = Boolean(this.extractValidCachedShoppingList(cached?.shopping_list));
    return { hasParsedMenu, hasShoppingList };
  }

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

        const validCachedCategories = this.extractValidCachedShoppingList(cached?.shopping_list);
        if (!forceRefresh && validCachedCategories) {
          console.log(`[ShoppingList] Cache HIT (v${this.SHOPPING_LIST_CACHE_VERSION}) for menu URL: ${cleanMenuUrl}`);
          return validCachedCategories;
        }
        if (cached?.shopping_list && !validCachedCategories) {
          console.log(`[ShoppingList] Stale or corrupted cached shopping_list detected. Auto-regenerating (v${this.SHOPPING_LIST_CACHE_VERSION}) for: ${cleanMenuUrl}`);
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
            shopping_list: {
              version: this.SHOPPING_LIST_CACHE_VERSION,
              categories: result,
            },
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
      // Pre-warm cache sequentially in the background (menu first, then shopping list)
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

  async getClinicalAnalyticsOverview(): Promise<any> {
    const [rawPatients, allProgress] = await Promise.all([
      this.findAll(),
      this.patientRepository.getAllProgressSummary(),
    ]);

    const parseNum = (v: any): number | null => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(String(v).replace(',', '.').replace(/[^\d.-]/g, ''));
      return Number.isFinite(n) ? n : null;
    };

    const cleanNum = cleanMetricNumber;

    const dedupMap = new Map<string, any>();
    for (const curr of rawPatients || []) {
      const key = (curr.email || curr.nombre || curr.id).toLowerCase();
      const existing = dedupMap.get(key);
      const currTime = curr.fecha_hoy ? new Date(curr.fecha_hoy).getTime() : 0;
      const extTime = existing?.fecha_hoy ? new Date(existing.fecha_hoy).getTime() : 0;
      if (!existing || currTime > extTime) {
        dedupMap.set(key, curr);
      }
    }

    const allUniquePatients = Array.from(dedupMap.values());
    const activePatients = allUniquePatients.filter((p: any) => !p.dado_de_baja);

    const normalizeGender = (raw: any): 'femenino' | 'masculino' | 'otro' => {
      const s = String(raw || '').trim().toLowerCase();
      if (!s) return 'otro';
      if (s.startsWith('f') || s.includes('mujer') || s.includes('femen')) return 'femenino';
      if (s.startsWith('m') || s.includes('hombre') || s.includes('masc')) return 'masculino';
      return 'otro';
    };

    const resolveAge = (p: any): number | null => {
      const direct = parseNum(p.edad);
      if (direct !== null && direct > 0 && direct < 120) return Math.round(direct);
      if (p.fecha_nacimiento) {
        const dob = new Date(p.fecha_nacimiento);
        if (!isNaN(dob.getTime())) {
          const diffMs = Date.now() - dob.getTime();
          const age = Math.floor(diffMs / (1000 * 60 * 60 * 24 * 365.25));
          if (age > 0 && age < 120) return age;
        }
      }
      return null;
    };

    const getAgeGroup = (age: number | null): string => {
      if (age === null) return 'sin_registro';
      if (age < 18) return '<18';
      if (age <= 25) return '18-25';
      if (age <= 35) return '26-35';
      if (age <= 45) return '36-45';
      if (age <= 55) return '46-55';
      return '56+';
    };

    // Demographics across all unique patients
    const genderCounts: Record<string, number> = { femenino: 0, masculino: 0, otro: 0 };
    const ageRangeOrder = ['<18', '18-25', '26-35', '36-45', '46-55', '56+', 'sin_registro'];
    const ageCounts: Record<string, number> = {};
    for (const r of ageRangeOrder) ageCounts[r] = 0;
    const validAges: number[] = [];

    let activePortalCount = 0;
    let pendingPortalCount = 0;
    let bajaPatientsCount = 0;
    let packagePatientsCount = 0;
    let singleVisitPatientsCount = 0;

    for (const p of allUniquePatients) {
      if (p.dado_de_baja) {
        bajaPatientsCount++;
      } else if (p.acceso_portal) {
        activePortalCount++;
      } else {
        pendingPortalCount++;
      }

      if (!p.dado_de_baja) {
        if (p.plan_citas && Number(p.plan_citas) > 0) packagePatientsCount++;
        else singleVisitPatientsCount++;
      }

      const g = normalizeGender(p.genero);
      genderCounts[g]++;

      const age = resolveAge(p);
      if (age !== null) validAges.push(age);
      ageCounts[getAgeGroup(age)]++;
    }

    const progressByPatient = new Map<string, any[]>();
    for (const row of allProgress || []) {
      if (!row.patient_id) continue;
      if (!progressByPatient.has(row.patient_id)) {
        progressByPatient.set(row.patient_id, []);
      }
      progressByPatient.get(row.patient_id)!.push(row);
    }
    for (const [, list] of progressByPatient) {
      list.sort((a, b) => {
        const da = new Date(a.date || a.created_at).getTime();
        const db = new Date(b.date || b.created_at).getTime();
        return da - db;
      });
    }

    const now = Date.now();
    let achievedCount = 0;
    let almostCount = 0;
    let inProgressCount = 0;
    let stalledCount = 0;
    let noGoalCount = 0;
    let totalWeightLostKg = 0;
    let totalFatLostKg = 0;
    let totalMuscleGainedKg = 0;
    const visceralDeltas: number[] = [];
    const waistDeltas: number[] = [];
    let packagesEndingSoonCount = 0;
    let staleFollowupCount = 0;
    let expiredMenusCount = 0;

    const byGoalStats: Record<string, { label: string; total: number; achieved: number; almost: number; progressSum: number }> = {
      bajar_peso: { label: 'Bajar Peso', total: 0, achieved: 0, almost: 0, progressSum: 0 },
      bajar_grasa: { label: 'Bajar Grasa', total: 0, achieved: 0, almost: 0, progressSum: 0 },
      subir_musculo: { label: 'Subir Músculo', total: 0, achieved: 0, almost: 0, progressSum: 0 },
    };

    interface MonthlyBucket {
      monthKey: string;
      label: string;
      fullLabel: string;
      weightLostKg: number;
      fatLostKg: number;
      muscleGainedKg: number;
      waistLostCm: number;
      checkinsCount: number;
      patientIdsSeen: Set<string>;
      newPatients: Array<{ id: string; nombre: string; email: string }>;
      dropouts: Array<{ id: string; nombre: string; email: string }>;
      patientWeightLossMap: Map<string, { id: string; nombre: string; email: string; weightLostKg: number }>;
      patientFatLossMap: Map<string, { id: string; nombre: string; email: string; fatLostKg: number; fatLostPct: number }>;
      patientMuscleGainMap: Map<string, { id: string; nombre: string; email: string; muscleGainedKg: number }>;
      weightDeltaSamples: Map<string, number>;
      fatDeltaSamples: Map<string, number>;
      muscleDeltaSamples: Map<string, number>;
      waistDeltaSamples: Map<string, number>;
      fatRelMap: Map<string, { id: string; nombre: string; email: string; initialVal: number; latestVal: number; absDelta: number; relativePct: number; daysElapsed: number; consentShare: boolean; consentScope: string; consentDate: string | null }>;
      weightRelMap: Map<string, { id: string; nombre: string; email: string; initialVal: number; latestVal: number; absDelta: number; relativePct: number; daysElapsed: number; consentShare: boolean; consentScope: string; consentDate: string | null }>;
      muscleRelMap: Map<string, { id: string; nombre: string; email: string; initialVal: number; latestVal: number; absDelta: number; relativePct: number; daysElapsed: number; consentShare: boolean; consentScope: string; consentDate: string | null }>;
      achievedInMonthCount: number;
    }

    const monthlyMap = new Map<string, MonthlyBucket>();
    const shortMonthFmt = new Intl.DateTimeFormat('es-MX', { month: 'short' });
    const fullMonthFmt = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric' });
    const toMonthKey = (dt: Date): string =>
      `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;

    for (let i = 23; i >= 0; i--) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - i);
      const key = toMonthKey(d);
      const rawShort = shortMonthFmt.format(d).replace('.', '');
      const label = rawShort.charAt(0).toUpperCase() + rawShort.slice(1);
      const rawFull = fullMonthFmt.format(d);
      const fullLabel = rawFull.charAt(0).toUpperCase() + rawFull.slice(1);
      monthlyMap.set(key, {
        monthKey: key,
        label,
        fullLabel,
        weightLostKg: 0,
        fatLostKg: 0,
        muscleGainedKg: 0,
        waistLostCm: 0,
        checkinsCount: 0,
        patientIdsSeen: new Set<string>(),
        newPatients: [],
        dropouts: [],
        patientWeightLossMap: new Map(),
        patientFatLossMap: new Map(),
        patientMuscleGainMap: new Map(),
        weightDeltaSamples: new Map(),
        fatDeltaSamples: new Map(),
        muscleDeltaSamples: new Map(),
        waistDeltaSamples: new Map(),
        fatRelMap: new Map(),
        weightRelMap: new Map(),
        muscleRelMap: new Map(),
        achievedInMonthCount: 0,
      });
    }

    // Track new patient registrations, dropouts, and historical progress across ALL unique patients
    for (const p of allUniquePatients) {
      const regRaw = p.created_at || p.fecha_hoy;
      if (regRaw) {
        const regDt = new Date(regRaw);
        if (!isNaN(regDt.getTime())) {
          const b = monthlyMap.get(toMonthKey(regDt));
          if (b) {
            b.newPatients.push({ id: p.id, nombre: p.nombre || 'Paciente', email: p.email || '' });
          }
        }
      }

      if (p.dado_de_baja) {
        const dropRaw = p.ultima_actualizacion || p.updated_at || p.fecha_hoy || p.created_at;
        if (dropRaw) {
          const dropDt = new Date(dropRaw);
          if (!isNaN(dropDt.getTime())) {
            const b = monthlyMap.get(toMonthKey(dropDt));
            if (b) {
              b.dropouts.push({ id: p.id, nombre: p.nombre || 'Paciente', email: p.email || '' });
            }
          }
        }
      }

      const pGender = normalizeGender(p.genero);
      const pConsentShare = true;
      const pConsentScope = 'iniciales';
      const pConsentDate = null;

      const pEntries = progressByPatient.get(p.id) || [];
      const pPhysValidation = validatePatientPhysiology(
        pEntries.map((e) => ({
          dateMs: new Date(e.date || e.created_at).getTime() || 0,
          weight: parseNum(e.weight),
          fatPct: parseNum(e.pgc ?? e.body_fat),
          muscleKg: parseNum(e.musculo_esqueletico ?? e.muscle_mass),
        })),
        pGender,
        parseNum(p.grasa_meta),
      );

      // Patient's per-metric validated baseline (first valid non-null measurement for each metric)
      // Requires >= 2 valid readings of that metric to contribute to the average-delta chart (Rule 1.4).
      const validWeights = pEntries
        .map((e, i) => ({ i, val: parseNum(e.weight) }))
        .filter((x) => !pPhysValidation.impossibleChangeIndices.has(x.i) && x.val !== null && x.val > 20 && x.val < 300);
      const validFats = pEntries
        .map((e, i) => ({ i, val: parseNum(e.pgc ?? e.body_fat) }))
        .filter((x) => !pPhysValidation.invalidFatIndices.has(x.i) && isValidBodyFatPct(x.val, pGender));
      const validMuscles = pEntries
        .map((e, i) => ({ i, val: parseNum(e.musculo_esqueletico ?? e.muscle_mass) }))
        .filter((x) => !pPhysValidation.impossibleChangeIndices.has(x.i) && x.val !== null && x.val > 5 && x.val < 120);
      const validWaists = pEntries
        .map((e, i) => ({ i, val: parseNum(e.cintura) }))
        .filter((x) => x.val !== null && x.val > 30 && x.val < 220);

      const baseW = validWeights.length >= 2 ? validWeights[0].val! : null;
      const baseF = validFats.length >= 2 ? validFats[0].val! : null;
      const baseM = validMuscles.length >= 2 ? validMuscles[0].val! : null;
      const baseC = validWaists.length >= 2 ? validWaists[0].val! : null;

      for (let idx = 0; idx < pEntries.length; idx++) {
        const e = pEntries[idx];
        const dt = new Date(e.date || e.created_at);
        if (isNaN(dt.getTime())) continue;
        const bucket = monthlyMap.get(toMonthKey(dt));
        if (!bucket) continue;

        bucket.checkinsCount++;
        bucket.patientIdsSeen.add(p.id);

        // Rule 1.4: Per-patient delta from their own first valid measurement of each metric
        if (!pPhysValidation.impossibleChangeIndices.has(idx)) {
          const currW = parseNum(e.weight);
          if (baseW !== null && currW !== null && currW > 20 && currW < 300) {
            bucket.weightDeltaSamples.set(p.id, currW - baseW);
          }
          const currM = parseNum(e.musculo_esqueletico ?? e.muscle_mass);
          if (baseM !== null && currM !== null && currM > 5 && currM < 120) {
            bucket.muscleDeltaSamples.set(p.id, currM - baseM);
          }
        }
        if (!pPhysValidation.invalidFatIndices.has(idx)) {
          const currF = parseNum(e.pgc ?? e.body_fat);
          if (baseF !== null && isValidBodyFatPct(currF, pGender)) {
            bucket.fatDeltaSamples.set(p.id, currF! - baseF);
          }
        }
        const currC = parseNum(e.cintura);
        if (baseC !== null && currC !== null && currC > 30 && currC < 220) {
          bucket.waistDeltaSamples.set(p.id, currC - baseC);
        }

        // Rule 1.2: Skip physiologically impossible measurements from KPIs & podiums
        if (pPhysValidation.impossibleChangeIndices.has(idx)) {
          continue;
        }

        if (idx > 0 && pPhysValidation.valid) {
          const prevEntry = pEntries[idx - 1];
          const prevDt = new Date(prevEntry.date || prevEntry.created_at);
          const daysElapsed = !isNaN(prevDt.getTime()) ? Math.max(1, Math.round((dt.getTime() - prevDt.getTime()) / 86400000)) : 0;

          const prevW = parseNum(prevEntry.weight);
          const currW = parseNum(e.weight);
          if (prevW !== null && currW !== null && prevW > currW && prevW > 0) {
            const lost = prevW - currW;
            bucket.weightLostKg += lost;
            const existingPerf = bucket.patientWeightLossMap.get(p.id);
            if (existingPerf) {
              existingPerf.weightLostKg += lost;
            } else {
              bucket.patientWeightLossMap.set(p.id, {
                id: p.id,
                nombre: p.nombre || 'Paciente',
                email: p.email || '',
                weightLostKg: lost,
              });
            }
            const relW = (lost / prevW) * 100;
            const prevRelW = bucket.weightRelMap.get(p.id);
            if (!prevRelW || relW > prevRelW.relativePct) {
              bucket.weightRelMap.set(p.id, {
                id: p.id,
                nombre: p.nombre || 'Paciente',
                email: p.email || '',
                initialVal: cleanNum(prevW, 1),
                latestVal: cleanNum(currW, 1),
                absDelta: cleanNum(lost, 1),
                relativePct: cleanNum(relW, 1),
                daysElapsed,
                consentShare: pConsentShare,
                consentScope: pConsentScope,
                consentDate: pConsentDate,
              });
            }
          }

          const prevF = parseNum(prevEntry.pgc ?? prevEntry.body_fat);
          const currF = parseNum(e.pgc ?? e.body_fat);
          if (
            prevW !== null &&
            currW !== null &&
            isValidBodyFatPct(prevF, pGender) &&
            isValidBodyFatPct(currF, pGender)
          ) {
            const fKg0 = prevW * (prevF! / 100);
            const fKg1 = currW * (currF! / 100);
            if (fKg0 > fKg1) {
              const fatLost = fKg0 - fKg1;
              const fatPctLost = prevF! > currF! ? prevF! - currF! : 0;
              bucket.fatLostKg += fatLost;
              const existingFat = bucket.patientFatLossMap.get(p.id);
              if (existingFat) {
                existingFat.fatLostKg += fatLost;
                existingFat.fatLostPct += fatPctLost;
              } else {
                bucket.patientFatLossMap.set(p.id, {
                  id: p.id,
                  nombre: p.nombre || 'Paciente',
                  email: p.email || '',
                  fatLostKg: fatLost,
                  fatLostPct: fatPctLost,
                });
              }
            }
            if (prevF! > currF! && prevF! > 0) {
              const relF = ((prevF! - currF!) / prevF!) * 100;
              const prevRelF = bucket.fatRelMap.get(p.id);
              if (!prevRelF || relF > prevRelF.relativePct) {
                bucket.fatRelMap.set(p.id, {
                  id: p.id,
                  nombre: p.nombre || 'Paciente',
                  email: p.email || '',
                  initialVal: cleanNum(prevF!, 1),
                  latestVal: cleanNum(currF!, 1),
                  absDelta: cleanNum(prevF! - currF!, 1),
                  relativePct: cleanNum(relF, 1),
                  daysElapsed,
                  consentShare: pConsentShare,
                  consentScope: pConsentScope,
                  consentDate: pConsentDate,
                });
              }
            }
          }

          const prevM = parseNum(prevEntry.musculo_esqueletico ?? prevEntry.muscle_mass);
          const currM = parseNum(e.musculo_esqueletico ?? e.muscle_mass);
          if (prevM !== null && currM !== null && currM > prevM && prevM > 0) {
            const muscleGain = currM - prevM;
            bucket.muscleGainedKg += muscleGain;
            const existingMuscle = bucket.patientMuscleGainMap.get(p.id);
            if (existingMuscle) {
              existingMuscle.muscleGainedKg += muscleGain;
            } else {
              bucket.patientMuscleGainMap.set(p.id, {
                id: p.id,
                nombre: p.nombre || 'Paciente',
                email: p.email || '',
                muscleGainedKg: muscleGain,
              });
            }
            const relM = (muscleGain / prevM) * 100;
            const prevRelM = bucket.muscleRelMap.get(p.id);
            if (!prevRelM || relM > prevRelM.relativePct) {
              bucket.muscleRelMap.set(p.id, {
                id: p.id,
                nombre: p.nombre || 'Paciente',
                email: p.email || '',
                initialVal: cleanNum(prevM, 1),
                latestVal: cleanNum(currM, 1),
                absDelta: cleanNum(muscleGain, 1),
                relativePct: cleanNum(relM, 1),
                daysElapsed,
                consentShare: pConsentShare,
                consentScope: pConsentScope,
                consentDate: pConsentDate,
              });
            }
          }

          const prevC = parseNum(prevEntry.cintura);
          const currC = parseNum(e.cintura);
          if (prevC !== null && currC !== null && prevC > currC) {
            bucket.waistLostCm += prevC - currC;
          }
        }
      }
    }

    const patientRows: any[] = [];
    const globalWeightLossList: Array<{ id: string; nombre: string; email: string; weightLostKg: number; initialKg: number; latestKg: number }> = [];
    const globalFatLossList: Array<{ id: string; nombre: string; email: string; fatLostKg: number; fatLostPct: number; initialPct: number; latestPct: number }> = [];
    const globalMuscleGainList: Array<{ id: string; nombre: string; email: string; muscleGainedKg: number; initialKg: number; latestKg: number }> = [];

    interface RelPodiumEntry {
      id: string;
      nombre: string;
      email: string;
      initialVal: number;
      latestVal: number;
      absDelta: number;
      relativePct: number;
      daysElapsed: number;
      consentShare: boolean;
      consentScope: string;
      consentDate: string | null;
    }

    const histFatRel: RelPodiumEntry[] = [];
    const histWeightRel: RelPodiumEntry[] = [];
    const histMuscleRel: RelPodiumEntry[] = [];
    let bestStreakPatient: { id: string; nombre: string; count: number; consentShare: boolean; consentScope: string } | null = null;
    let firstAchievedPatient: { id: string; nombre: string; goalLabel: string; consentShare: boolean; consentScope: string } | null = null;

    let dataNeedsReviewCount = 0;
    let measuredLast30DaysCount = 0;
    let withGoalsAnd2PlusCount = 0;

    for (const p of activePatients) {
      const entries = progressByPatient.get(p.id) || [];
      const first = entries[0] || null;
      const latest = entries.length > 0 ? entries[entries.length - 1] : null;
      const prev = entries.length > 1 ? entries[entries.length - 2] : null;
      const patientGender = normalizeGender(p.genero);
      const consentShare = true;
      const consentScope = 'iniciales';
      const consentDate = null;

      if (entries.length >= 2 && (!bestStreakPatient || entries.length > bestStreakPatient.count)) {
        bestStreakPatient = {
          id: p.id,
          nombre: p.nombre || 'Paciente',
          count: entries.length,
          consentShare,
          consentScope,
        };
      }

      // Rule 1.2: Full physiological validation (fat % min/max, fat goal, >30% jump in <30 days)
      const physValidation = validatePatientPhysiology(
        entries.map((e) => ({
          dateMs: new Date(e.date || e.created_at).getTime() || 0,
          weight: parseNum(e.weight),
          fatPct: parseNum(e.pgc ?? e.body_fat),
          muscleKg: parseNum(e.musculo_esqueletico ?? e.muscle_mass),
        })),
        patientGender,
        parseNum(p.grasa_meta),
      );
      const dataNeedsReview = !physValidation.valid;
      const dataReviewReason = physValidation.reasons.length > 0 ? physValidation.reasons.join(' · ') : null;
      if (dataNeedsReview) dataNeedsReviewCount++;

      // Only include physiologically valid patients in KPI totals, records & podiums
      if (first && latest && entries.length >= 2 && !dataNeedsReview) {
        const dt0 = new Date(first.date || first.created_at);
        const dt1 = new Date(latest.date || latest.created_at);
        const daysElapsed = !isNaN(dt0.getTime()) && !isNaN(dt1.getTime())
          ? Math.max(1, Math.round((dt1.getTime() - dt0.getTime()) / 86400000))
          : 0;

        const w0 = parseNum(first.weight);
        const w1 = parseNum(latest.weight);
        if (w0 !== null && w1 !== null && w0 > w1 && w0 > 0) {
          const wLost = w0 - w1;
          totalWeightLostKg += wLost;
          globalWeightLossList.push({
            id: p.id,
            nombre: p.nombre || 'Paciente',
            email: p.email || '',
            weightLostKg: cleanNum(wLost, 1),
            initialKg: cleanNum(w0, 1),
            latestKg: cleanNum(w1, 1),
          });
          histWeightRel.push({
            id: p.id,
            nombre: p.nombre || 'Paciente',
            email: p.email || '',
            initialVal: cleanNum(w0, 1),
            latestVal: cleanNum(w1, 1),
            absDelta: cleanNum(wLost, 1),
            relativePct: cleanNum((wLost / w0) * 100, 1),
            daysElapsed,
            consentShare,
            consentScope,
            consentDate,
          });
        }
        const f0 = parseNum(first.pgc ?? first.body_fat);
        const f1 = parseNum(latest.pgc ?? latest.body_fat);
        if (w0 !== null && w1 !== null && isValidBodyFatPct(f0, patientGender) && isValidBodyFatPct(f1, patientGender)) {
          const fatKg0 = w0 * (f0! / 100);
          const fatKg1 = w1 * (f1! / 100);
          if (fatKg0 > fatKg1) {
            const fLostKg = fatKg0 - fatKg1;
            const fLostPct = f0! > f1! ? f0! - f1! : 0;
            totalFatLostKg += fLostKg;
            globalFatLossList.push({
              id: p.id,
              nombre: p.nombre || 'Paciente',
              email: p.email || '',
              fatLostKg: cleanNum(fLostKg, 1),
              fatLostPct: cleanNum(fLostPct, 1),
              initialPct: cleanNum(f0!, 1),
              latestPct: cleanNum(f1!, 1),
            });
          }
          if (f0! > f1! && f0! > 0) {
            histFatRel.push({
              id: p.id,
              nombre: p.nombre || 'Paciente',
              email: p.email || '',
              initialVal: cleanNum(f0!, 1),
              latestVal: cleanNum(f1!, 1),
              absDelta: cleanNum(f0! - f1!, 1),
              relativePct: cleanNum(((f0! - f1!) / f0!) * 100, 1),
              daysElapsed,
              consentShare,
              consentScope,
              consentDate,
            });
          }
        }
        const m0 = parseNum(first.musculo_esqueletico ?? first.muscle_mass);
        const m1 = parseNum(latest.musculo_esqueletico ?? latest.muscle_mass);
        if (m0 !== null && m1 !== null && m1 > m0 && m0 > 0) {
          const mGained = m1 - m0;
          totalMuscleGainedKg += mGained;
          globalMuscleGainList.push({
            id: p.id,
            nombre: p.nombre || 'Paciente',
            email: p.email || '',
            muscleGainedKg: cleanNum(mGained, 1),
            initialKg: cleanNum(m0, 1),
            latestKg: cleanNum(m1, 1),
          });
          histMuscleRel.push({
            id: p.id,
            nombre: p.nombre || 'Paciente',
            email: p.email || '',
            initialVal: cleanNum(m0, 1),
            latestVal: cleanNum(m1, 1),
            absDelta: cleanNum(mGained, 1),
            relativePct: cleanNum((mGained / m0) * 100, 1),
            daysElapsed,
            consentShare,
            consentScope,
            consentDate,
          });
        }
        const gv0 = parseNum(first.gv);
        const gv1 = parseNum(latest.gv);
        if (gv0 !== null && gv1 !== null) visceralDeltas.push(gv1 - gv0);

        const c0 = parseNum(first.cintura);
        const c1 = parseNum(latest.cintura);
        if (c0 !== null && c1 !== null) waistDeltas.push(c1 - c0);
      }

      const planCitas = p.plan_citas ? Number(p.plan_citas) : 0;
      const planDone = p.plan_citas_completadas ? Number(p.plan_citas_completadas) : 0;
      const packageEndingSoon = planCitas > 0 && (planCitas - planDone) <= 1 && (planCitas - planDone) >= 0;
      if (packageEndingSoon) packagesEndingSoonCount++;

      const primaryMenu = p.current_menus && p.current_menus.length > 0 ? p.current_menus[0] : null;
      const menuUrl = primaryMenu?.url || p.menu_url;
      const menuDate = primaryMenu?.uploaded_at || p.menu_created_at;
      const durationLimit = p.plan_duration_days != null ? Number(p.plan_duration_days) : 21;
      const menuExpired = Boolean(menuUrl && menuDate && ((now - new Date(menuDate).getTime()) / 86400000) > durationLimit);
      if (menuExpired) expiredMenusCount++;

      const daysSinceLastProgress = latest
        ? Math.floor((now - new Date(latest.date || latest.created_at).getTime()) / 86400000)
        : null;
      if (daysSinceLastProgress !== null && daysSinceLastProgress > 30) {
        staleFollowupCount++;
      }
      if (daysSinceLastProgress !== null && daysSinceLastProgress <= 30) {
        measuredLast30DaysCount++;
      }

      const goalType: string | null = p.meta_objetivo || null;
      let unit = 'kg';
      let initialVal: number | null = null;
      let latestVal: number | null = null;
      let prevVal: number | null = null;
      let targetVal: number | null = null;
      let sparkline: number[] = [];

      if (goalType === 'bajar_grasa') {
        unit = '%';
        targetVal = parseNum(p.grasa_meta);
        initialVal = first ? parseNum(first.pgc ?? first.body_fat) : null;
        latestVal = latest ? parseNum(latest.pgc ?? latest.body_fat) : null;
        prevVal = prev ? parseNum(prev.pgc ?? prev.body_fat) : null;
        sparkline = entries.slice(-6).map((e) => parseNum(e.pgc ?? e.body_fat)).filter((n): n is number => n !== null);
      } else if (goalType === 'subir_musculo') {
        unit = 'kg';
        targetVal = parseNum(p.musculo_meta);
        initialVal = first ? parseNum(first.musculo_esqueletico ?? first.muscle_mass) : null;
        latestVal = latest ? parseNum(latest.musculo_esqueletico ?? latest.muscle_mass) : null;
        prevVal = prev ? parseNum(prev.musculo_esqueletico ?? prev.muscle_mass) : null;
        sparkline = entries.slice(-6).map((e) => parseNum(e.musculo_esqueletico ?? e.muscle_mass)).filter((n): n is number => n !== null);
      } else {
        unit = 'kg';
        targetVal = parseNum(p.peso_meta);
        initialVal = (first ? parseNum(first.weight) : null) ?? parseNum(p.peso_habitual);
        latestVal = latest ? parseNum(latest.weight) : null;
        prevVal = prev ? parseNum(prev.weight) : null;
        sparkline = entries.slice(-6).map((e) => parseNum(e.weight)).filter((n): n is number => n !== null);
      }

      const recentDelta = latestVal !== null && prevVal !== null ? cleanNum(latestVal - prevVal, 2) : null;
      const totalDelta = latestVal !== null && initialVal !== null ? cleanNum(latestVal - initialVal, 2) : null;

      // Rule 1.1: Strict goal progress evaluation via centralized metricsRules
      const goalEval = evaluateGoalProgress({
        goalType: (goalType as ClinicalGoalType | null) || null,
        initialVal,
        latestVal,
        targetVal,
        recentDelta,
        entriesCount: entries.length,
        daysSinceLastProgress,
        dataNeedsReview,
      });

      const progressPct = goalEval.progressPct;
      const status = goalEval.status;

      if (goalType && targetVal !== null && entries.length >= METRICS_RULES.goal.minMeasurementsForAchieved) {
        withGoalsAnd2PlusCount++;
      }

      if (status === 'no_goal') {
        noGoalCount++;
      } else if (status === 'achieved') {
        achievedCount++;
        if (latest) {
          const latestDt = new Date(latest.date || latest.created_at);
          if (!isNaN(latestDt.getTime())) {
            const b = monthlyMap.get(toMonthKey(latestDt));
            if (b) b.achievedInMonthCount++;
          }
        }
        if (!firstAchievedPatient) {
          firstAchievedPatient = {
            id: p.id,
            nombre: p.nombre || 'Paciente',
            goalLabel: goalType === 'bajar_grasa' ? 'Meta de grasa' : goalType === 'subir_musculo' ? 'Meta de músculo' : 'Meta de peso',
            consentShare,
            consentScope,
          };
        }
      } else if (status === 'almost') {
        almostCount++;
      } else if (status === 'stalled' || status === 'no_progress' || status === 'already_met_at_start') {
        stalledCount++;
      } else {
        inProgressCount++;
      }

      if (goalType && byGoalStats[goalType] && status !== 'no_goal') {
        byGoalStats[goalType].total++;
        byGoalStats[goalType].progressSum += progressPct;
        if (status === 'achieved') byGoalStats[goalType].achieved++;
        if (status === 'almost') byGoalStats[goalType].almost++;
      }

      const patientAge = resolveAge(p);
      const patientAgeGroup = getAgeGroup(patientAge);

      patientRows.push({
        id: p.id,
        nombre: p.nombre,
        email: p.email,
        gender: patientGender,
        age: patientAge,
        ageGroup: patientAgeGroup,
        goalType,
        unit,
        initialVal: initialVal !== null ? cleanNum(initialVal, 1) : null,
        latestVal: latestVal !== null ? cleanNum(latestVal, 1) : null,
        targetVal: targetVal !== null ? cleanNum(targetVal, 1) : null,
        progressPct,
        recentDelta,
        totalDelta,
        status,
        daysSinceLastProgress,
        entriesCount: entries.length,
        planCitas,
        planCitasCompletadas: planDone,
        packageEndingSoon,
        menuExpired,
        sparkline,
        dataNeedsReview,
        dataReviewReason,
        consentShare,
        consentDate,
        consentScope,
      });
    }

    const withGoalsCount = achievedCount + almostCount + inProgressCount + stalledCount;
    const successRatePct = withGoalsCount > 0 ? Math.round((achievedCount / withGoalsCount) * 100) : 0;
    const avgVisceralFatDelta = visceralDeltas.length > 0
      ? cleanNum(visceralDeltas.reduce((a, b) => a + b, 0) / visceralDeltas.length, 2)
      : 0;
    const avgWaistDeltaCm = waistDeltas.length > 0
      ? cleanNum(waistDeltas.reduce((a, b) => a + b, 0) / waistDeltas.length, 1)
      : 0;

    const totalAllPatients = allUniquePatients.length;
    const avgAge = validAges.length > 0 ? Math.round(validAges.reduce((a, b) => a + b, 0) / validAges.length) : null;
    const minAge = validAges.length > 0 ? Math.min(...validAges) : null;
    const maxAge = validAges.length > 0 ? Math.max(...validAges) : null;

    const ageLabels: Record<string, string> = {
      '<18': '< 18 años',
      '18-25': '18–25',
      '26-35': '26–35',
      '36-45': '36–45',
      '46-55': '46–55',
      '56+': '56+',
      sin_registro: 'Sin edad',
    };

    const buildPodiumPayload = (
      list: RelPodiumEntry[],
      metric: 'fat' | 'weight' | 'muscle',
      isMonthlyScope: boolean,
    ) => {
      const { approved, outliersForReview } = filterPodiumCandidates(list, metric, isMonthlyScope);
      return {
        allEligibleCount: approved.length,
        entries: approved.slice(0, 10),
        outliersForReview: outliersForReview.slice(0, 10),
      };
    };

    const pickFeaturedCandidates = (
      fatList: RelPodiumEntry[],
      weightList: RelPodiumEntry[],
      isMonthlyScope: boolean,
    ) => {
      const validFat = filterPodiumCandidates(fatList, 'fat', isMonthlyScope).approved.map((x) => ({
        ...x,
        metric: 'fat' as const,
        metricLabel: 'de grasa',
        sign: '−',
        unit: '%',
      }));
      if (validFat.length > 0) return validFat.slice(0, 5);

      const validWeight = filterPodiumCandidates(weightList, 'weight', isMonthlyScope).approved.map((x) => ({
        ...x,
        metric: 'weight' as const,
        metricLabel: 'de peso',
        sign: '−',
        unit: 'kg',
      }));
      return validWeight.slice(0, 5);
    };

    const avgMapDelta = (map: Map<string, number>): { avg: number | null; n: number } => {
      const vals = Array.from(map.values());
      if (vals.length === 0) return { avg: null, n: 0 };
      return {
        avg: cleanNum(vals.reduce((a, b) => a + b, 0) / vals.length, 1),
        n: vals.length,
      };
    };

    const allMonthlyBuckets = Array.from(monthlyMap.values());
    const last12Buckets = allMonthlyBuckets.slice(-12);

    const evolutionSeries = allMonthlyBuckets.map((m) => {
      const wDelta = avgMapDelta(m.weightDeltaSamples);
      const fDelta = avgMapDelta(m.fatDeltaSamples);
      const mDelta = avgMapDelta(m.muscleDeltaSamples);
      const cDelta = avgMapDelta(m.waistDeltaSamples);
      return {
        monthKey: m.monthKey,
        label: m.label,
        fullLabel: m.fullLabel,
        avgDeltaWeightKg: wDelta.avg,
        nWeight: wDelta.n,
        avgDeltaFatPct: fDelta.avg,
        nFat: fDelta.n,
        avgDeltaMuscleKg: mDelta.avg,
        nMuscle: mDelta.n,
        avgDeltaWaistCm: cDelta.avg,
        nWaist: cDelta.n,
        weightLostKg: cleanNum(m.weightLostKg, 1),
        fatLostKg: cleanNum(m.fatLostKg, 1),
        muscleGainedKg: cleanNum(m.muscleGainedKg, 1),
        waistLostCm: cleanNum(m.waistLostCm, 1),
        measurementsCount: m.checkinsCount,
      };
    });

    const adherencePct = activePatients.length > 0
      ? Math.round((measuredLast30DaysCount / activePatients.length) * 100)
      : 0;

    const consultationStats = computeConsultationStatsFromProgress(allProgress || []);

    return {
      summary: {
        totalPatients: totalAllPatients,
        totalActive: activePatients.length,
        withPackageCount: packagePatientsCount,
        withGoalsCount,
        withGoalsAnd2PlusCount,
        achievedCount,
        almostCount,
        inProgressCount,
        stalledCount,
        noGoalCount,
        successRatePct,
        adherencePct,
        measuredLast30DaysCount,
        dataNeedsReviewCount,
        totalWeightLostKg: cleanNum(totalWeightLostKg, 1),
        totalFatLostKg: cleanNum(totalFatLostKg, 1),
        totalMuscleGainedKg: cleanNum(totalMuscleGainedKg, 1),
        avgVisceralFatDelta,
        avgWaistDeltaCm,
        packagesEndingSoonCount,
        staleFollowupCount,
        expiredMenusCount,
        appointmentsThisWeekCount: consultationStats.weekCount,
      },
      consultationStats,
      demographics: {
        totalPatients: totalAllPatients,
        avgAge,
        minAge,
        maxAge,
        patientTypes: [
          { key: 'active_portal', label: 'Activos en Portal', count: activePortalCount, pct: totalAllPatients ? Math.round((activePortalCount / totalAllPatients) * 100) : 0, color: '#10b981' },
          { key: 'pending_portal', label: 'Sin Acceso Portal', count: pendingPortalCount, pct: totalAllPatients ? Math.round((pendingPortalCount / totalAllPatients) * 100) : 0, color: '#f59e0b' },
          { key: 'baja', label: 'En Pausa / Baja', count: bajaPatientsCount, pct: totalAllPatients ? Math.round((bajaPatientsCount / totalAllPatients) * 100) : 0, color: '#94a3b8' },
        ],
        planTypes: {
          withPackage: packagePatientsCount,
          singleVisit: singleVisitPatientsCount,
        },
        genders: [
          { key: 'femenino', label: 'Femenino', count: genderCounts['femenino'], pct: totalAllPatients ? Math.round((genderCounts['femenino'] / totalAllPatients) * 100) : 0, color: '#C81E57' },
          { key: 'masculino', label: 'Masculino', count: genderCounts['masculino'], pct: totalAllPatients ? Math.round((genderCounts['masculino'] / totalAllPatients) * 100) : 0, color: '#0284c7' },
          { key: 'otro', label: 'No especificado', count: genderCounts['otro'], pct: totalAllPatients ? Math.round((genderCounts['otro'] / totalAllPatients) * 100) : 0, color: '#94a3b8' },
        ].filter((g) => g.count > 0),
        ageRanges: ageRangeOrder
          .map((key) => ({
            key,
            label: ageLabels[key],
            count: ageCounts[key],
            pct: totalAllPatients ? Math.round((ageCounts[key] / totalAllPatients) * 100) : 0,
          }))
          .filter((r) => r.count > 0),
      },
      byGoal: Object.entries(byGoalStats).map(([key, val]) => ({
        goalType: key,
        label: val.label,
        total: val.total,
        achieved: val.achieved,
        almost: val.almost,
        avgProgressPct: val.total > 0 ? Math.round(val.progressSum / val.total) : 0,
      })),
      evolutionSeries,
      monthlyTrend: last12Buckets
        .slice(-6)
        .map((m) => ({
          monthKey: m.monthKey,
          label: m.label,
          fullLabel: m.fullLabel,
          weightLostKg: cleanNum(m.weightLostKg, 1),
          muscleGainedKg: cleanNum(m.muscleGainedKg, 1),
          checkinsCount: m.checkinsCount,
          newPatientsCount: m.newPatients.length,
          dropoutsCount: m.dropouts.length,
        })),
      monthlyBreakdown: last12Buckets.map((m) => {
        const uniquePatientsSeen = m.patientIdsSeen.size;
        const patientsWhoLost = m.patientWeightLossMap.size;
        const topPerformers = Array.from(m.patientWeightLossMap.values())
          .sort((a, b) => b.weightLostKg - a.weightLostKg)
          .slice(0, 5)
          .map((x) => ({
            ...x,
            weightLostKg: cleanNum(x.weightLostKg, 1),
          }));

        const topFatLoss = Array.from(m.patientFatLossMap.values())
          .sort((a, b) => b.fatLostKg - a.fatLostKg)
          .slice(0, 5)
          .map((x) => ({
            ...x,
            fatLostKg: cleanNum(x.fatLostKg, 1),
            fatLostPct: cleanNum(x.fatLostPct, 1),
          }));

        const topMuscleGain = Array.from(m.patientMuscleGainMap.values())
          .sort((a, b) => b.muscleGainedKg - a.muscleGainedKg)
          .slice(0, 5)
          .map((x) => ({
            ...x,
            muscleGainedKg: cleanNum(x.muscleGainedKg, 1),
          }));

        const mFatRel = Array.from(m.fatRelMap.values());
        const mWeightRel = Array.from(m.weightRelMap.values());
        const mMuscleRel = Array.from(m.muscleRelMap.values());
        const featuredCandidates = pickFeaturedCandidates(mFatRel, mWeightRel, true);

        return {
          monthKey: m.monthKey,
          label: m.label,
          fullLabel: m.fullLabel,
          newPatientsCount: m.newPatients.length,
          newPatients: m.newPatients,
          dropoutsCount: m.dropouts.length,
          dropouts: m.dropouts,
          netGrowth: m.newPatients.length - m.dropouts.length,
          weightLostKg: cleanNum(m.weightLostKg, 1),
          fatLostKg: cleanNum(m.fatLostKg, 1),
          muscleGainedKg: cleanNum(m.muscleGainedKg, 1),
          waistLostCm: cleanNum(m.waistLostCm, 1),
          checkinsCount: m.checkinsCount,
          uniquePatientsSeen,
          achievedInMonthCount: m.achievedInMonthCount,
          avgWeightLostPerPatientKg:
            patientsWhoLost > 0 ? cleanNum(m.weightLostKg / patientsWhoLost, 2) : 0,
          topPerformers,
          topFatLoss,
          topMuscleGain,
          podiums: {
            fat: buildPodiumPayload(mFatRel, 'fat', true),
            weight: buildPodiumPayload(mWeightRel, 'weight', true),
            muscle: buildPodiumPayload(mMuscleRel, 'muscle', true),
          },
          featuredTransformation: featuredCandidates[0] || null,
          featuredTransformationCandidates: featuredCandidates,
        };
      }),
      historicalResults: {
        weightLostKg: cleanNum(totalWeightLostKg, 1),
        fatLostKg: cleanNum(totalFatLostKg, 1),
        muscleGainedKg: cleanNum(totalMuscleGainedKg, 1),
        podiums: {
          fat: buildPodiumPayload(histFatRel, 'fat', false),
          weight: buildPodiumPayload(histWeightRel, 'weight', false),
          muscle: buildPodiumPayload(histMuscleRel, 'muscle', false),
        },
        featuredTransformation: pickFeaturedCandidates(histFatRel, histWeightRel, false)[0] || null,
        featuredTransformationCandidates: pickFeaturedCandidates(histFatRel, histWeightRel, false),
        milestones: {
          achievedCount,
          withGoalsCount: withGoalsAnd2PlusCount,
          bestMeasurementStreak: bestStreakPatient,
          firstWin: firstAchievedPatient,
        },
      },
      globalRecords: {
        topWeightLoss: globalWeightLossList.sort((a, b) => b.weightLostKg - a.weightLostKg).slice(0, 3),
        topFatLoss: globalFatLossList.sort((a, b) => b.fatLostKg - a.fatLostKg).slice(0, 3),
        topMuscleGain: globalMuscleGainList.sort((a, b) => b.muscleGainedKg - a.muscleGainedKg).slice(0, 3),
      },
      patients: patientRows,
    };
  }
}
