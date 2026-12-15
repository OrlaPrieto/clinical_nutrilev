import { Injectable, HttpException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  CopyObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import * as crypto from 'crypto';
import { SupabaseService } from '../common/supabase.service';

export interface DishImageEntry {
  slug: string;
  tokens: string[];
  hash: string;
}

export interface DishImagesManifestResponse {
  updatedAt: string;
  publicUrl: string;
  entries: DishImageEntry[];
}

export interface UploadedImageFile {
  buffer: Buffer;
  mimetype: string;
  size?: number;
  originalname?: string;
}

export interface MissingDishItem {
  platillo: string;
  count: number;
  tiempos: string[];
  suggestedSlug: string;
}

const SPANISH_STOP_WORDS = new Set([
  'de', 'del', 'la', 'las', 'el', 'los', 'con', 'sin', 'en',
  'a', 'al', 'y', 'o', 'e', 'para', 'por', 'un', 'una', 'unos', 'unas',
  'tipo', 'estilo', 'natural', 'light', 'integral', 'fresco', 'fresca',
  'frescos', 'frescas', 'picado', 'picada', 'asado', 'asada', 'horno',
  'horneado', 'horneada', 'horneados', 'horneadas', 'fit', 'saludable',
  'saludables', 'griego', 'descremada', 'descremado', 'magra', 'magro',
  'pechuga', 'mixta', 'mixto', 'sencilla', 'sencillo',
]);

const DISH_TYPE_ANCHORS = new Set([
  'sandwich', 'tostada', 'taco', 'quesadilla', 'mollete', 'burrito', 'wrap',
  'pizzerola', 'hamburguesa', 'enchilada', 'chilaquil', 'flauta', 'licuado',
  'jugo', 'sopa', 'caldo', 'pozole', 'ceviche', 'ensalada', 'bowl', 'pasta',
  'codito', 'fideo', 'avena', 'cereal', 'yogurt', 'hot', 'omelette', 'pan',
  'toast', 'galleta', 'brownie', 'carlota', 'gelatina', 'picadillo',
  'albondiga', 'tinga', 'huevo', 'pescado', 'salmon',
]);

const ALLOWED_MIME_TYPES = new Set(['image/webp', 'image/jpeg', 'image/png']);
const MANIFEST_KEY = 'dishes/manifest.json';

@Injectable()
export class DishImagesService {
  private readonly logger = new Logger(DishImagesService.name);
  private cachedManifest: { data: DishImagesManifestResponse; expiresAt: number } | null = null;
  private manifestLock: Promise<void> = Promise.resolve();

  private async withManifestLock<T>(fn: () => Promise<T>): Promise<T> {
    const previous = this.manifestLock;
    let release!: () => void;
    this.manifestLock = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  constructor(
    private readonly configService: ConfigService,
    private readonly supabaseService: SupabaseService,
  ) {}

  private getR2Config() {
    const accessKeyId = this.configService.get<string>('CLOUDFLARE_R2_ACCESS_KEY_ID');
    const secretAccessKey = this.configService.get<string>('CLOUDFLARE_R2_SECRET_ACCESS_KEY');
    const endpoint = this.configService.get<string>('CLOUDFLARE_R2_ENDPOINT');
    const bucket = this.configService.get<string>('CLOUDFLARE_R2_BUCKET_NAME');
    const publicUrl = (this.configService.get<string>('CLOUDFLARE_R2_PUBLIC_URL') || '').replace(/\/+$/, '');

    if (!accessKeyId || !secretAccessKey || !endpoint || !bucket || !publicUrl) {
      throw new HttpException('Cloudflare R2 is not configured on the server', 503);
    }

    const s3 = new S3Client({
      region: 'auto',
      endpoint,
      credentials: { accessKeyId, secretAccessKey },
    });

    return { s3, bucket, publicUrl };
  }

  normalizeText(raw: string): string {
    return (raw || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  toSlug(raw: string): string {
    return this.normalizeText(raw).replace(/\s+/g, '-').slice(0, 100);
  }

  extractTokens(slug: string): string[] {
    const tokens = slug
      .split('-')
      .filter((t) => t.length > 1 && !SPANISH_STOP_WORDS.has(t));
    return Array.from(new Set(tokens));
  }

  async getManifest(forceRefresh = false): Promise<DishImagesManifestResponse> {
    if (!forceRefresh && this.cachedManifest && Date.now() < this.cachedManifest.expiresAt) {
      return this.cachedManifest.data;
    }

    const { s3, bucket, publicUrl } = this.getR2Config();
    try {
      const response = await s3.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: MANIFEST_KEY,
        }),
      );
      const bodyStr = await response.Body?.transformToString('utf-8');
      const parsed = bodyStr ? JSON.parse(bodyStr) : {};
      const entries: DishImageEntry[] = Array.isArray(parsed.entries) ? parsed.entries : [];

      const result: DishImagesManifestResponse = {
        updatedAt: parsed.updatedAt || new Date().toISOString(),
        publicUrl,
        entries,
      };

      this.cachedManifest = {
        data: result,
        expiresAt: Date.now() + 60_000,
      };
      return result;
    } catch (err: any) {
      if (err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404) {
        return { updatedAt: new Date().toISOString(), publicUrl, entries: [] };
      }
      this.logger.error('Failed to read dishes/manifest.json from R2', err);
      throw new HttpException('Could not load dish images catalog from R2', 500);
    }
  }

  private async saveManifest(entries: DishImageEntry[]): Promise<DishImagesManifestResponse> {
    const { s3, bucket, publicUrl } = this.getR2Config();
    const sorted = [...entries].sort((a, b) => a.slug.localeCompare(b.slug));
    const updatedAt = new Date().toISOString();

    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: MANIFEST_KEY,
        Body: Buffer.from(JSON.stringify({ updatedAt, entries: sorted }), 'utf-8'),
        ContentType: 'application/json; charset=utf-8',
        CacheControl: 'public, max-age=60, stale-while-revalidate=300',
      }),
    );

    const result: DishImagesManifestResponse = { updatedAt, publicUrl, entries: sorted };
    this.cachedManifest = { data: result, expiresAt: Date.now() + 60_000 };
    return result;
  }

  async upsertDishImage(
    dishName: string,
    file: UploadedImageFile,
    targetSlug?: string,
    previousSlug?: string,
  ): Promise<{ entry: DishImageEntry; url: string; manifest: DishImagesManifestResponse }> {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new HttpException('Image file is required', 400);
    }
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      throw new HttpException('Only WebP, JPEG, and PNG images are supported', 400);
    }

    const slug = targetSlug ? this.toSlug(targetSlug) : this.toSlug(dishName);
    if (!slug || slug.length < 2) {
      throw new HttpException('A valid dish name is required', 400);
    }

    const cleanPrevSlug = previousSlug ? this.toSlug(previousSlug) : undefined;
    const { s3, bucket, publicUrl } = this.getR2Config();
    const hash = crypto.createHash('sha256').update(file.buffer).digest('hex').slice(0, 8);
    const tokens = this.extractTokens(slug);

    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: `dishes/${slug}.webp`,
        Body: file.buffer,
        ContentType: file.mimetype || 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );

    if (cleanPrevSlug && cleanPrevSlug !== slug) {
      await s3.send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: `dishes/${cleanPrevSlug}.webp`,
        }),
      );
    }

    const entry: DishImageEntry = { slug, tokens, hash };
    const manifest = await this.withManifestLock(async () => {
      const current = await this.getManifest(true);
      const filtered = current.entries.filter(
        (e) => e.slug !== slug && (!cleanPrevSlug || e.slug !== cleanPrevSlug),
      );
      filtered.push(entry);
      return this.saveManifest(filtered);
    });
    const url = `${publicUrl}/dishes/${slug}.webp?v=${hash}`;

    this.logger.log(`[DishImages] Upserted "${slug}" (${file.buffer.length} bytes, hash=${hash})`);
    return { entry, url, manifest };
  }

  async renameDishImage(
    oldSlug: string,
    newName: string,
  ): Promise<{ entry: DishImageEntry; url: string; manifest: DishImagesManifestResponse }> {
    const cleanOld = this.toSlug(oldSlug);
    const cleanNew = this.toSlug(newName);

    if (!cleanOld || !cleanNew || cleanNew.length < 2) {
      throw new HttpException('A valid dish name is required', 400);
    }

    const { s3, bucket, publicUrl } = this.getR2Config();
    const current = await this.getManifest(true);
    const existing = current.entries.find((e) => e.slug === cleanOld);

    if (!existing) {
      throw new HttpException('Original dish image not found in catalog', 404);
    }

    if (cleanOld === cleanNew) {
      return {
        entry: existing,
        url: `${publicUrl}/dishes/${existing.slug}.webp?v=${existing.hash}`,
        manifest: current,
      };
    }

    await s3.send(
      new CopyObjectCommand({
        Bucket: bucket,
        CopySource: `${bucket}/dishes/${cleanOld}.webp`,
        Key: `dishes/${cleanNew}.webp`,
        MetadataDirective: 'REPLACE',
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );

    await s3.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: `dishes/${cleanOld}.webp`,
      }),
    );

    const renamedEntry: DishImageEntry = {
      slug: cleanNew,
      tokens: this.extractTokens(cleanNew),
      hash: existing.hash,
    };

    const manifest = await this.withManifestLock(async () => {
      const latest = await this.getManifest(true);
      const updatedEntries = latest.entries.filter((e) => e.slug !== cleanOld && e.slug !== cleanNew);
      updatedEntries.push(renamedEntry);
      return this.saveManifest(updatedEntries);
    });
    const url = `${publicUrl}/dishes/${cleanNew}.webp?v=${renamedEntry.hash}`;

    this.logger.log(`[DishImages] Renamed "${cleanOld}" -> "${cleanNew}"`);
    return { entry: renamedEntry, url, manifest };
  }

  async deleteDishImage(slug: string): Promise<{ deleted: string; manifest: DishImagesManifestResponse }> {
    const cleanSlug = this.toSlug(slug);
    if (!cleanSlug) {
      throw new HttpException('Invalid dish slug', 400);
    }

    const { s3, bucket } = this.getR2Config();
    await s3.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: `dishes/${cleanSlug}.webp`,
      }),
    );

    const manifest = await this.withManifestLock(async () => {
      const current = await this.getManifest(true);
      const remaining = current.entries.filter((e) => e.slug !== cleanSlug);
      return this.saveManifest(remaining);
    });

    this.logger.log(`[DishImages] Deleted "${cleanSlug}"`);
    return { deleted: cleanSlug, manifest };
  }

  async getMissingDishesFromRecentMenus(): Promise<{
    menusAnalyzed: number;
    missing: MissingDishItem[];
  }> {
    const manifest = await this.getManifest(true);
    const client: any = this.supabaseService.getClient();

    const { data: rows, error } = await client
      .from('ai_menu_cache')
      .select('parsed_menu, created_at')
      .not('parsed_menu', 'is', null)
      .order('created_at', { ascending: false })
      .limit(25);

    if (error) {
      this.logger.error('Failed to query ai_menu_cache for missing dishes', error);
      throw new HttpException('Could not scan recent menus', 500);
    }

    const slugSet = new Set(manifest.entries.map((e) => e.slug));
    const indexed = manifest.entries.map((e) => {
      const tokenSet = new Set(this.extractTokens(e.slug));
      const anchors = new Set([...tokenSet].filter((t) => DISH_TYPE_ANCHORS.has(t)));
      return { slug: e.slug, tokenSet, anchors };
    });

    const isMatched = (dishName: string): boolean => {
      const slug = this.toSlug(dishName);
      if (!slug) return true;
      if (slugSet.has(slug)) return true;

      const qTokens = this.extractTokens(slug);
      if (qTokens.length === 0) return true;
      const qSet = new Set(qTokens);
      const qAnchors = new Set([...qSet].filter((t) => DISH_TYPE_ANCHORS.has(t)));
      const qHead = qTokens[0];
      const qHeadIsAnchor = DISH_TYPE_ANCHORS.has(qHead);

      for (const c of indexed) {
        if (c.tokenSet.size === 0) continue;
        if (qHeadIsAnchor && !c.anchors.has(qHead)) continue;
        let anchorMismatch = false;
        for (const a of c.anchors) {
          if (!qAnchors.has(a)) {
            anchorMismatch = true;
            break;
          }
        }
        if (anchorMismatch) continue;

        let overlap = 0;
        for (const t of qSet) {
          if (c.tokenSet.has(t)) overlap++;
        }
        if (overlap === 0) continue;
        if (c.tokenSet.size >= 2 && overlap === c.tokenSet.size) return true;
        const dice = (2 * overlap) / (qSet.size + c.tokenSet.size);
        if (dice >= 0.72) return true;
      }

      return false;
    };

    const missingMap = new Map<string, { platillo: string; count: number; tiempos: Set<string>; suggestedSlug: string }>();

    for (const row of rows || []) {
      const parsed = row.parsed_menu;
      if (!parsed || !Array.isArray(parsed.secciones)) continue;
      for (const sec of parsed.secciones) {
        if (!Array.isArray(sec.tiempos_comida)) continue;
        for (const meal of sec.tiempos_comida) {
          const dishName = (meal?.platillo || '').trim();
          if (!dishName || isMatched(dishName)) continue;

          const key = dishName.toLowerCase();
          if (!missingMap.has(key)) {
            missingMap.set(key, {
              platillo: dishName,
              count: 0,
              tiempos: new Set<string>(),
              suggestedSlug: this.toSlug(dishName),
            });
          }
          const item = missingMap.get(key)!;
          item.count++;
          if (meal.tiempo) item.tiempos.add(meal.tiempo);
        }
      }
    }

    const missing: MissingDishItem[] = Array.from(missingMap.values())
      .map((item) => ({
        platillo: item.platillo,
        count: item.count,
        tiempos: Array.from(item.tiempos),
        suggestedSlug: item.suggestedSlug,
      }))
      .sort((a, b) => b.count - a.count || a.platillo.localeCompare(b.platillo));

    return {
      menusAnalyzed: (rows || []).length,
      missing,
    };
  }
}
