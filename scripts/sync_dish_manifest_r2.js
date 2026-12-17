#!/usr/bin/env node
/**
 * Safely merges local dish-images-manifest.ts entries into the live remote
 * `dishes/manifest.json` in Cloudflare R2, preserving all existing remote
 * entries and dynamic aliases created from the Admin UI.
 *
 * Usage:
 *   npm run sync:dishes-manifest
 */

const fs = require('fs');
const path = require('path');
const { S3Client, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');

const ROOT = path.resolve(__dirname, '..');
const MANIFEST_TS_PATH = path.join(ROOT, 'apps/frontend/src/app/shared/data/dish-images-manifest.ts');
const REMOTE_MANIFEST_KEY = 'dishes/manifest.json';

function loadEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) {
    throw new Error('Missing .env file at project root.');
  }
  const env = {};
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex > 0) {
      env[trimmed.slice(0, eqIndex).trim()] = trimmed
        .slice(eqIndex + 1)
        .trim()
        .replace(/^['"]|['"]$/g, '');
    }
  }
  return env;
}

function loadLocalEntries() {
  const content = fs.readFileSync(MANIFEST_TS_PATH, 'utf8');
  const entries = new Map();
  const re = /\{\s*slug:\s*'([^']+)',\s*tokens:\s*\[([^\]]*)\],\s*hash:\s*'([^']+)'\s*\}/g;
  let match;
  while ((match = re.exec(content)) !== null) {
    const slug = match[1];
    const tokens = match[2]
      .split(',')
      .map((s) => s.trim().replace(/^'|'$/g, ''))
      .filter(Boolean);
    entries.set(slug, { slug, tokens, hash: match[3] });
  }
  return entries;
}

async function main() {
  const env = loadEnv();
  const bucket = env.CLOUDFLARE_R2_BUCKET_NAME;
  const publicUrl = (env.CLOUDFLARE_R2_PUBLIC_URL || '').replace(/\/+$/, '');

  if (
    !env.CLOUDFLARE_R2_ACCESS_KEY_ID ||
    !env.CLOUDFLARE_R2_SECRET_ACCESS_KEY ||
    !env.CLOUDFLARE_R2_ENDPOINT ||
    !bucket ||
    !publicUrl
  ) {
    throw new Error('Incomplete Cloudflare R2 credentials in .env.');
  }

  const s3 = new S3Client({
    region: 'auto',
    endpoint: env.CLOUDFLARE_R2_ENDPOINT,
    credentials: {
      accessKeyId: env.CLOUDFLARE_R2_ACCESS_KEY_ID,
      secretAccessKey: env.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
    },
  });

  const localEntries = loadLocalEntries();

  let remote = { updatedAt: new Date().toISOString(), publicUrl, entries: [], aliases: {} };
  try {
    const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: REMOTE_MANIFEST_KEY }));
    const raw = await res.Body.transformToString('utf8');
    remote = JSON.parse(raw);
  } catch (err) {
    console.warn(`[sync-dishes-manifest] Could not read existing remote manifest (${err.message}); creating new one.`);
  }

  const beforeCount = Array.isArray(remote.entries) ? remote.entries.length : 0;
  const merged = new Map();
  for (const entry of remote.entries || []) {
    merged.set(entry.slug, entry);
  }
  for (const [slug, entry] of localEntries.entries()) {
    if (!merged.has(slug)) {
      merged.set(slug, entry);
    }
  }

  const sortedEntries = Array.from(merged.values()).sort((a, b) => a.slug.localeCompare(b.slug));
  const nextPayload = {
    updatedAt: new Date().toISOString(),
    publicUrl: remote.publicUrl || publicUrl,
    entries: sortedEntries,
    aliases: remote.aliases || {},
  };

  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: REMOTE_MANIFEST_KEY,
      Body: JSON.stringify(nextPayload),
      ContentType: 'application/json; charset=utf-8',
      CacheControl: 'no-cache, max-age=0',
    })
  );

  console.log(
    `[sync-dishes-manifest] Synced ${bucket}/${REMOTE_MANIFEST_KEY}: ${beforeCount} -> ${sortedEntries.length} entries (${Object.keys(nextPayload.aliases).length} aliases preserved).`
  );
}

main().catch((err) => {
  console.error('[sync-dishes-manifest] Error:', err);
  process.exit(1);
});
