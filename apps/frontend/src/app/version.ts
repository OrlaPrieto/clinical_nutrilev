// Dual-channel release versions:
// - PATIENT_VERSION is the main public app version (shown on Login & Patient Portal).
//   Bump it when changes affect Login, Patient Portal (/portal), or shared global features.
// - ADMIN_VERSION is ONLY for the Nutritionist Panel (/patients, /clinical-analytics, etc.).
//   Bump it when changes only affect the Nutritionist Panel so patients/login are not affected.
export const PATIENT_VERSION = '2.0.10';
export const APP_VERSION = PATIENT_VERSION;
export const ADMIN_VERSION = '2.2.7';
