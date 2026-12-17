const fs = require('fs');
const path = require('path');

// Read environment variables (provided by Vercel or locally)
const supabaseUrl = process.env.VITE_SUPABASE_URL || 'https://fhzoyojghnaimmczefyc.supabase.co';
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY || '';
const apiUrl = process.env.API_URL || 'https://clinical-nutrilev.onrender.com/api';
const r2PublicUrl = (process.env.CLOUDFLARE_R2_PUBLIC_URL || 'https://pub-8e3ead955e824751aea36dba45c5f50b.r2.dev').replace(/\/+$/, '');

const envConfigFile = `export const environment = {
  production: true,
  supabaseUrl: '${supabaseUrl}',
  supabaseKey: '${supabaseKey}',
  apiUrl: '${apiUrl}',
  r2PublicUrl: '${r2PublicUrl}',
  menuDurationDays: 7,
  vapidPublicKey: 'BGkIPrJdZSc-BYUlBo9Ums7lIBO3Bh4rEVvFrgXP2hXxuvNH-BKRc5Nuf1XpT-xVNRYOM59lhRiZ2-BGRT9k2CQ',
  gaMeasurementId: 'G-CTM431SENR'
};
`;

// Output path for the production environment file
const dirPath = path.join(__dirname, 'apps', 'frontend', 'src', 'environments');
const filePath = path.join(dirPath, 'environment.prod.ts');

// Ensure directory exists
if (!fs.existsSync(dirPath)) {
  fs.mkdirSync(dirPath, { recursive: true });
}

fs.writeFileSync(filePath, envConfigFile, 'utf8');
console.log(`[set-env] Dynamically generated environment.prod.ts:
  - Supabase URL: ${supabaseUrl}
  - Backend API URL: ${apiUrl}`);
