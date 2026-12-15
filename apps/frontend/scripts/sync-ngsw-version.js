#!/usr/bin/env node
/**
 * Syncs APP_VERSION, PATIENT_VERSION, and ADMIN_VERSION from src/app/version.ts
 * into ngsw-config.json's `appData` so Angular's SwUpdate can filter update banners by user role.
 */
const fs = require('fs');
const path = require('path');

const versionFile = path.join(__dirname, '../src/app/version.ts');
const ngswFile = path.join(__dirname, '../ngsw-config.json');

const versionSrc = fs.readFileSync(versionFile, 'utf8');
const extract = (name) => {
  const match = versionSrc.match(new RegExp(`export\\s+const\\s+${name}\\s*=\\s*['"]([^'"]+)['"]`));
  return match ? match[1] : null;
};

const patientVersion = extract('PATIENT_VERSION') || extract('APP_VERSION') || '1.0.0';
const appVersion = extract('APP_VERSION') || patientVersion;
const adminVersion = extract('ADMIN_VERSION') || appVersion;

const ngswConfig = JSON.parse(fs.readFileSync(ngswFile, 'utf8'));
ngswConfig.appData = {
  ...(ngswConfig.appData || {}),
  version: appVersion,
  patientVersion,
  adminVersion,
};

fs.writeFileSync(ngswFile, JSON.stringify(ngswConfig, null, 2) + '\n', 'utf8');
console.log(
  `[sync-ngsw-version] Synced ngsw-config.json appData -> app: ${appVersion}, patient: ${patientVersion}, admin: ${adminVersion}`
);
