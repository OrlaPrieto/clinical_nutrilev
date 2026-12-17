#!/usr/bin/env node
/**
 * Daily automated backup of Clinical Nutrilev Supabase tables
 * (`patients` and `patient_progress`) into `<repo>/backups/`.
 *
 * Output:
 *  - backups/nutrilev_backup_YYYY-MM-DD.tar.gz (compressed archive, 30-day retention)
 *  - backups/latest/{patients,patient_progress}.{json,csv} (instant access to latest copy)
 *
 * Usage:
 *  node scripts/backup_tables.js
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { createClient } = require('@supabase/supabase-js');

const REPO_ROOT = path.resolve(__dirname, '..');
const BACKUP_ENV_PATH = path.join(REPO_ROOT, '.env.backup');
const ENV_PATH = path.join(REPO_ROOT, '.env');
const BACKUP_ROOT = path.join(REPO_ROOT, 'backups');
const RETENTION_DAYS = 30;
const PAGE_SIZE = 1000;
const TABLES = ['patients', 'patient_progress'];

function loadEnv(envPath) {
  if (!fs.existsSync(envPath)) {
    throw new Error(`No .env file found at ${envPath}`);
  }
  const env = {};
  const lines = fs.readFileSync(envPath, 'utf8').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
      env[key] = val;
    }
  }
  return env;
}

function notifyMacOS(title, message) {
  if (process.platform !== 'darwin') return;
  try {
    const safeTitle = title.replace(/"/g, '\\"');
    const safeMsg = message.replace(/"/g, '\\"');
    execFileSync('osascript', [
      '-e',
      `display notification "${safeMsg}" with title "${safeTitle}"`,
    ]);
  } catch {
    // Ignore notification errors in headless sessions
  }
}

function toCsv(rows) {
  if (!rows || rows.length === 0) return '';
  const headersSet = new Set();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      headersSet.add(key);
    }
  }
  const headers = Array.from(headersSet);

  const escapeCell = (val) => {
    if (val === null || val === undefined) return '';
    const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCell(row[h])).join(','));
  }
  // UTF-8 BOM so Excel/Numbers render Spanish accents properly
  return '\uFEFF' + lines.join('\n');
}

async function fetchAllRows(supabase, tableName) {
  const allRows = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabase
      .from(tableName)
      .select('*')
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      throw new Error(`Failed querying "${tableName}" at offset ${offset}: ${error.message}`);
    }
    if (!data || data.length === 0) break;

    allRows.push(...data);
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return allRows;
}

function pruneOldArchives(backupDir, retentionDays) {
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  let removed = 0;

  for (const entry of fs.readdirSync(backupDir)) {
    if (!/^nutrilev_backup_\d{4}-\d{2}-\d{2}\.tar\.gz$/.test(entry)) continue;
    const fullPath = path.join(backupDir, entry);
    const stat = fs.statSync(fullPath);
    if (stat.mtimeMs < cutoffMs) {
      fs.unlinkSync(fullPath);
      removed++;
    }
  }
  return removed;
}

async function main() {
  const startedAt = new Date();
  const dateStamp = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chihuahua',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(startedAt);

  console.log(`[${startedAt.toISOString()}] Starting Nutrilev daily Supabase backup (${dateStamp})...`);

  const envFile = fs.existsSync(BACKUP_ENV_PATH) ? BACKUP_ENV_PATH : ENV_PATH;
  const env = loadEnv(envFile);
  const supabaseUrl = env.BACKUP_SUPABASE_URL || env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const serviceKey = env.BACKUP_SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceKey) {
    throw new Error('Missing VITE_SUPABASE_URL/SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  fs.mkdirSync(BACKUP_ROOT, { recursive: true });
  const stageDir = path.join(BACKUP_ROOT, `.stage_${dateStamp}`);
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  const counts = {};
  for (const table of TABLES) {
    const rows = await fetchAllRows(supabase, table);
    counts[table] = rows.length;
    fs.writeFileSync(path.join(stageDir, `${table}.json`), JSON.stringify(rows, null, 2), 'utf8');
    fs.writeFileSync(path.join(stageDir, `${table}.csv`), toCsv(rows), 'utf8');
    console.log(`  - ${table}: ${rows.length} rows exported`);
  }

  if (!counts.patients || counts.patients === 0) {
    fs.rmSync(stageDir, { recursive: true, force: true });
    throw new Error('Safety abort: patients table returned 0 rows.');
  }

  const manifest = {
    created_at: startedAt.toISOString(),
    date: dateStamp,
    supabase_host: new URL(supabaseUrl).host,
    tables: counts,
  };
  fs.writeFileSync(path.join(stageDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  // Create compressed daily archive
  const archiveName = `nutrilev_backup_${dateStamp}.tar.gz`;
  const archivePath = path.join(BACKUP_ROOT, archiveName);
  execFileSync('tar', ['-czf', archivePath, '-C', stageDir, '.']);

  // Refresh backups/latest/ for quick inspection
  const latestDir = path.join(BACKUP_ROOT, 'latest');
  fs.rmSync(latestDir, { recursive: true, force: true });
  fs.renameSync(stageDir, latestDir);

  const removed = pruneOldArchives(BACKUP_ROOT, RETENTION_DAYS);
  const sizeKB = (fs.statSync(archivePath).size / 1024).toFixed(1);

  console.log(
    `✅ Backup complete: ${archiveName} (${sizeKB} KB) | patients=${counts.patients}, patient_progress=${counts.patient_progress} | pruned=${removed}`
  );
}

main().catch((err) => {
  console.error('❌ Backup failed:', err?.message || err);
  notifyMacOS('Clinical Nutrilev — Error en Respaldo', String(err?.message || err).slice(0, 140));
  process.exit(1);
});
