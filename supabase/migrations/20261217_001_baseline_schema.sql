-- ============================================================================
-- Baseline Schema Documentation (Idempotent) — Clinical Nutrilev
-- Date: 2026-12-17
-- Purpose: Establish a versioned baseline of core tables and indexes so all
--          future schema changes are tracked in Git alongside TypeScript DTOs.
-- ============================================================================

-- 1. Core Patients Table (columns documented; safe to run on existing DB)
CREATE TABLE IF NOT EXISTS public.patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  nombre TEXT NOT NULL,
  telefono TEXT,
  edad INTEGER,
  genero TEXT,
  fecha_hoy TEXT,
  fecha_nacimiento TEXT,
  estado_civil TEXT,
  direccion TEXT,
  estatura TEXT,
  motivos_consulta TEXT,
  recomendacion_fuente TEXT,
  antecedentes_patologicos TEXT,
  toma_medicamentos TEXT,
  enfermedades TEXT,
  medicamentos TEXT,
  cirugias TEXT,
  antecedentes_familiares TEXT,
  alcohol TEXT,
  tabaco TEXT,
  sueno TEXT,
  hace_ejercicio TEXT,
  ejercicio_detalles TEXT,
  alergias_alimentarias TEXT,
  profesion TEXT,
  tipo_actividad_horario TEXT,
  laboratorios TEXT,
  comidas_dia TEXT,
  comidas_dia_otro TEXT,
  comida_comprada TEXT,
  comida_comprada_otro TEXT,
  quien_cocina TEXT,
  quien_cocina_otro TEXT,
  alimentos_preferidos TEXT,
  alimentos_no_agradan TEXT,
  suplementos_si_no TEXT,
  suplementos_cuales TEXT,
  dieta_especial TEXT,
  salud_femenina_ciclo TEXT,
  peso_habitual TEXT,
  peso_meta TEXT,
  grasa_meta TEXT,
  musculo_meta TEXT,
  meta_objetivo TEXT,
  cambios_peso_detalle TEXT,
  notas TEXT,
  menu_url TEXT,
  menu_notes TEXT,
  menu_created_at TIMESTAMPTZ,
  current_menus JSONB,
  plan_citas INTEGER,
  plan_citas_completadas INTEGER DEFAULT 0,
  plan_duration_days INTEGER DEFAULT 7,
  dado_de_baja BOOLEAN NOT NULL DEFAULT FALSE,
  acceso_portal BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ultima_actualizacion TIMESTAMPTZ,
  foto_url TEXT
);

-- 2. Clinical Progress Measurements
CREATE TABLE IF NOT EXISTS public.patient_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  weight TEXT,
  body_fat TEXT,
  muscle_mass TEXT,
  cintura TEXT,
  cadera TEXT,
  abdomen TEXT,
  imc TEXT,
  notes TEXT,
  numero_cita INTEGER,
  date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. AI Menu Cache (Parsed Menus, Shopping Lists, Copilot Suggestions)
CREATE TABLE IF NOT EXISTS public.ai_menu_cache (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_url TEXT NOT NULL UNIQUE,
  patient_email TEXT,
  parsed_menu JSONB,
  shopping_list JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Push Subscriptions
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  subscription_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Glucose Logs
CREATE TABLE IF NOT EXISTS public.glucose_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_email TEXT NOT NULL,
  glucose_value NUMERIC NOT NULL,
  measurement_type TEXT,
  notes TEXT,
  measured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Helpful lookup indexes (idempotent)
CREATE INDEX IF NOT EXISTS idx_patients_email_lower ON public.patients (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_patient_progress_patient_date ON public.patient_progress (patient_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_email_lower ON public.push_subscriptions (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_glucose_logs_email_date ON public.glucose_logs (LOWER(patient_email), measured_at DESC);
