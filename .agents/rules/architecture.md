---
trigger: model_decision
description: Architecture patterns and exemplar references for creating Angular 21 components/services, NestJS modules/endpoints/DTOs, Flask/Gemini AI routes, Supabase SQL migrations, Google Calendar sync, and Cloudflare R2 dish manifest updates.
---

# Clinical Nutrilev — Architecture & Implementation Patterns

Follow the exact conventions of the best-structured files already in this repository. Do not invent new folder hierarchies or third-party dependencies.

> **Test-First Rule:** Before implementing any new component logic, service, endpoint, DTO field, or bug fix, write the corresponding Jest (`*.spec.ts`) or Python (`apps/api-python/tests/test_*.py`) test first, verify it fails for the right reason, and only then write the implementation until `npm run test:all` passes.

## 1. Frontend (Angular 21) — `apps/frontend/src/app/`

### Exemplar Files
- **Complex Interactive Organism:** `shared/components/organisms/portal-plan/` (`portal-plan.ts`, `portal-plan.html`, `portal-plan.css`)
- **Admin Page (Signals + Charts):** `pages/clinical-analytics/`
- **Core Service:** `core/services/patient.service.ts`, `core/services/toast.service.ts`
- **Routing & Guards:** `app.routes.ts`, `core/guards/role.guard.ts`

### Rules for New Components, Pages & Services
1. **Placement (Atomic Design):**
   - `shared/components/atoms/` — stateless base UI elements (`button`, `badge`, `icon`, `input`, `select`).
   - `shared/components/molecules/` — small reusable compositions (`bottom-sheet`, `dish-image`, `stat-card`, `search-input`).
   - `shared/components/organisms/` — feature-complete UI sections (`portal-plan`, `patient-detail`, `patient-list`, `appointment-calendar`).
   - `pages/` — route-level containers only.
2. **Component Conventions:**
   - Standalone components (`standalone: true` / default in Angular 21) with explicit `imports: [...]`.
   - Use **Signals** (`signal()`, `computed()`, `effect()`, `input()`, `output()`) instead of mutable class fields or `BehaviorSubject` for view state.
   - Inject dependencies with `inject(...)` rather than large constructors where consistent with the module.
   - Prefer Angular control flow (`@if`, `@for (...; track ...)`, `@switch`).
3. **Routing:**
   - Every route in `app.routes.ts` MUST be lazy-loaded using `loadComponent: () => import('./pages/...').then(m => m.XComponent)` and protected with `canActivate: [roleGuard(['admin'])]` or `roleGuard(['patient'])`.
4. **Release Versioning (`apps/frontend/src/app/version.ts`):**
   - `PATIENT_VERSION` (re-exported as `APP_VERSION`) controls patient PWA update prompts.
   - `ADMIN_VERSION` controls nutritionist panel update prompts.
   - Only bump the version matching the audience affected by the change; `scripts/sync-ngsw-version.js` syncs it automatically on build.

## 2. Backend API Gateway (NestJS 11) — `apps/api-main/src/`

### Exemplar Files
- **Controller:** `patients/patient.controller.ts`
- **Service:** `patients/patient.service.ts`, `dish-images/dish-images.service.ts`
- **Repository:** `patients/patient.repository.ts`
- **DTO + Contract Tests:** `patients/dto/update-patient.dto.ts`, `patients/dto/patient-dto.validation.spec.ts`
- **AI Proxy & Logging:** `common/services/ai-gateway.service.ts`

### Rules for New Endpoints & Modules
1. **Layered Structure:** Keep HTTP concerns in `*.controller.ts`, business rules in `*.service.ts`, and Supabase queries in `*.repository.ts` (or `SupabaseService` for simple modules). Register everything in `<feature>.module.ts`.
2. **DTO Validation (Zero Silent Drops / Zero 400 Crashes):**
   - Global `ValidationPipe` runs with `whitelist: true` and `forbidNonWhitelisted: true`.
   - Every property the frontend sends in a `POST` / `PATCH` / `PUT` body MUST be declared with `class-validator` decorators in the corresponding DTO.
   - Whenever you add or rename a DB column used by the frontend, update the DTO AND add a test case in `*.validation.spec.ts`.
3. **Auth & Rate Limiting:**
   - Protect admin routes with `@UseGuards(AdminGuard)` (from `common/guards/`) and sensitive/AI endpoints with `@Throttle(...)` (`@nestjs/throttler`).
4. **Supabase Query Safety:**
   - Never call `.single()` or `.maybeSingle()` when filtering `patients` by `email` (historical duplicate emails exist and cause HTTP 406/400). Use `.select()` and filter the returned array deterministically in the service/repository.
5. **Upstream AI Calls:**
   - Route all calls to `apps/api-python` through `AiGatewayService` (`FLASK_API_URL`) so timeouts, headers, and upstream error status/body logging remain centralized.

## 3. Python AI Microservice (Flask + Gemini) — `apps/api-python/` & `api/`

### Exemplar Files
- **Flask App:** `apps/api-python/app.py`
- **Gemini Service:** `apps/api-python/services/ai_service.py`
- **Vercel Entrypoint:** `api/index.py`, `api/requirements.txt`, `vercel.json`
- **Infra Contract Test:** `apps/api-python/tests/test_infra_contract.py`

### Rules for AI Endpoints
1. **Vercel Serverless Contract (CRITICAL):**
   - Production serves `apps/api-python` via Vercel Serverless (`api/index.py` + `api/requirements.txt` + `/api/:path* -> /api/index.py` in `vercel.json`, placed BEFORE the SPA catch-all).
   - Any new Python package added to `apps/api-python/requirements.txt` MUST also be reflected in `api/requirements.txt`.
   - Keep `apps/api-python/tests/test_infra_contract.py` green.
2. **Stateless Execution:** Never store job/task status in Python global dicts or thread-locals. Endpoints must be stateless synchronous calls or persist state in Supabase.
3. **Google GenAI SDK & Resilience:**
   - Always use `from google import genai` and `client = genai.Client()` (`google-genai`). Never import `google.generativeai`.
   - Cap rate-limit retry backoff at **10 seconds**; if Gemini requests a longer wait, immediately fall back to `gemini-3.1-flash-lite` to avoid 120s Render/Cloudflare proxy timeouts.

## 4. Database, Calendar & R2 Storage Integrations

- **Supabase Migrations (`supabase/migrations/`):** Write idempotent SQL (`IF NOT EXISTS`, `CREATE OR REPLACE`) with clear timestamped filenames. Mirror any new patient/progress columns in `libs/shared` interfaces and NestJS DTOs.
- **Google Calendar Confirmation Colors:**
  - Paid appointment (`colorId` `'2'` or `'7'`) → `'3'` (Lavender) on confirmation.
  - All other appointments → `'10'` (Sage) on confirmation.
  - Cancelled appointment → `'11'` (Tomato).
  - Keep this mapping synchronized with the sibling `automation_nutrilev` repository.
- **Cloudflare R2 Dish Images (`nutrilev-patient-menus`):**
  - Production reads the live catalog from `dishes/manifest.json` in R2, NOT only from the bundled TypeScript fallback.
  - After uploading `dishes/<slug>.webp` images, always update `apps/frontend/src/app/shared/data/dish-images-manifest.ts` AND publish/merge the remote manifest via `npm run sync:dishes-manifest` (preserving existing `aliases` and admin-uploaded entries).
  - For `/Users/orla09i/Desktop/new gemini nutrilev` batch uploads, never crop images unless explicitly requested (`sharp().rotate().resize({ width: 1024, withoutEnlargement: true }).webp({ quality: 82 })`).
