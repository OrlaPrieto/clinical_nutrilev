-- Migration: Add patient results-sharing consent columns for editorial social cards
-- Run in Supabase SQL Editor on production/staging database.

ALTER TABLE public.patients
  ADD COLUMN IF NOT EXISTS autoriza_compartir_resultados BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS fecha_consentimiento_resultados TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS alcance_consentimiento_resultados TEXT NULL DEFAULT 'iniciales';

COMMENT ON COLUMN public.patients.autoriza_compartir_resultados IS 'Whether the patient explicitly consented to sharing anonymized/named clinical progress results.';
COMMENT ON COLUMN public.patients.fecha_consentimiento_resultados IS 'Timestamp when results-sharing consent was granted or updated.';
COMMENT ON COLUMN public.patients.alcance_consentimiento_resultados IS 'Allowed identity display scope: iniciales | primer_nombre | nombre_completo | anonimo.';
