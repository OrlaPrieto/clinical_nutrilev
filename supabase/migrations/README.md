# Supabase SQL Migrations — Clinical Nutrilev

This directory is the **versioned source of truth** for Supabase (PostgreSQL) schema changes.

## Golden Rules
1. **Never modify a column only from the Supabase UI without adding its migration here.**
2. Name each new migration using the format `YYYYMMDD_NNN_short_description.sql` (e.g. `20261220_002_add_audit_logs.sql`).
3. Always write **idempotent** SQL (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`).
4. In the **same commit** as each migration, update:
   - `libs/shared/src/models/interfaces.ts`
   - NestJS DTOs (`apps/api-main/src/**/dto/*.dto.ts`)
   - DTO contract tests (`patient-dto.validation.spec.ts`)

## How to Apply a Migration
- **Manually:** copy and run the `.sql` file in **Supabase Dashboard → SQL Editor** (first in dev, then in prod).
- **With Supabase CLI:** `supabase db push` (if you link the project with `supabase link`).
