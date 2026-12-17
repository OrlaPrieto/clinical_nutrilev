# Supabase SQL Migrations — Clinical Nutrilev

Esta carpeta es la **fuente de verdad versionada** de los cambios de esquema en Supabase (PostgreSQL).

## Reglas de oro
1. **Nunca modifiques una columna solo desde la UI de Supabase sin agregar su migración aquí.**
2. Nombra cada nueva migración con el formato `YYYYMMDD_NNN_descripcion_corta.sql` (ej. `20261220_002_add_audit_logs.sql`).
3. Escribe siempre SQL **idempotente** (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`).
4. En el **mismo commit** de cada migración, actualiza:
   - `libs/shared/src/models/interfaces.ts`
   - Los DTOs de NestJS (`apps/api-main/src/**/dto/*.dto.ts`)
   - Los tests de contrato DTO (`patient-dto.validation.spec.ts`)

## Cómo aplicar una migración
- **Manualmente:** copiar y ejecutar el archivo `.sql` en **Supabase Dashboard → SQL Editor** (primero en dev, luego en prod).
- **Con Supabase CLI:** `supabase db push` (si enlazas el proyecto con `supabase link`).
