# Clinical Nutrilev — Agent Context & Rules

## 1. Project Overview & Tech Stack
**Clinical Nutrilev** is a nutrition clinic management platform (admin panel + patient PWA portal + AI menu parsing/copilot + shopping lists + push/email notifications + Cloudflare R2 dish catalog).

- **Monorepo:** npm workspaces (`apps/frontend`, `apps/api-main`) + `apps/api-python` + `libs/shared` + `supabase/migrations` + `scripts/`.
- **Frontend (`apps/frontend`, Vercel):** Angular `21.2.25` (standalone, Signals, PWA `@angular/service-worker`), Angular Material/CDK `21.2.14`, Tailwind CSS `3.4.19` (`darkMode: 'class'`), TypeScript `5.9.3`, Jest `30.4.2`, `html-to-image` `1.11.13`, `jspdf` `4.2.1`, `@supabase/supabase-js` `2.105.4`.
- **Backend API Gateway (`apps/api-main`, Render):** NestJS `11.2.7`, `@nestjs/throttler` `6.8.0`, `@nestjs/axios` `4.0.1`, `class-validator` `0.15.1`, `@supabase/supabase-js` `2.105.4`, `@aws-sdk/client-s3` `3.1079.0`, `googleapis` `173.0.0`, `web-push` `3.6.7`, `pdf-lib` `1.17.1`, `helmet` `8.1.0`, Jest `30.4.2`, ESLint `9.39.4`.
- **AI Microservice (`apps/api-python`, Vercel Serverless via `api/index.py` + `vercel.json`):** Flask `3.1.3`, `Flask-Cors` `6.0.5`, `Flask-Limiter` `3.12`, `google-genai` `1.75.0`, `python-docx` `1.2.0`, `pypdf` `6.21.4`, `Pillow` `11.3.0`, `resend` `2.58.0`.

## 2. Folder Structure & Architecture
```text
clinical_nutrilev/
├── api/                        # CRITICAL Vercel Python entrypoint (index.py, requirements.txt)
├── vercel.json                 # CRITICAL /api/:path* -> /api/index.py rewrite (before SPA fallback)
├── apps/
│   ├── frontend/src/app/
│   │   ├── core/               # Services, guards (roleGuard), interceptors, models
│   │   ├── pages/              # Lazy-loaded routes: login, dashboard, portal, menu-automation,
│   │   │                       # clinical-analytics, notifications-admin, dish-images-admin
│   │   ├── shared/
│   │   │   ├── components/     # Strict Atomic Design: atoms/, molecules/, organisms/
│   │   │   └── data/           # Static/fallback catalogs (dish-images-manifest.ts, equivalences)
│   │   ├── app.routes.ts       # All routes lazy-loaded via loadComponent + roleGuard
│   │   └── version.ts          # Dual release versions: PATIENT_VERSION (APP_VERSION) & ADMIN_VERSION
│   ├── api-main/src/           # NestJS modules: ai, appointments, auth, common, database,
│   │                           # dish-images, notifications, patients (controller/service/repository/dto)
│   └── api-python/             # Flask app.py, services/ai_service.py, tests/test_infra_contract.py
├── libs/shared/                # Shared TypeScript interfaces across frontend & api-main
├── supabase/migrations/        # Idempotent PostgreSQL migrations
└── scripts/                    # sync-dishes-manifest.mjs, backup-supabase.mjs, upload-dish-images.mjs
```

## 3. Core Commands
- **Dev (all services):** `npm start`
- **Build:** `npm run build` (or `npm run build --workspace=apps/frontend`, `npm run build --workspace=apps/api-main`)
- **Lint (backend):** `npm run lint --workspace=apps/api-main`
- **Mandatory verification before finishing any code change:** `npm run test:all` (runs NestJS Jest, Angular Jest, and Python unittest/infra contract suite — must pass 100%).
- **R2 Dish Manifest Sync:** `npm run sync:dishes-manifest`
- **DB Backup (local prod snapshot):** `npm run backup:db`

## 4. General Coding & Workflow Rules
- **Test-First Development (TDD — MANDATORY):** Never write or modify production feature/bugfix code without creating or updating the corresponding unit/contract tests **first** (Red → Green → Refactor). Every new endpoint, DTO field, service method, UI logic, or bug fix must start with a failing test covering the expected behavior, then implement the minimal code to make `npm run test:all` pass.
- **Language:** Write ALL code, comments, identifiers, docs, and Git commits (Conventional Commits) in **English**. User-facing UI copy stays in **Spanish**; chat replies match the user's language.
- **Strict Typing & Validation:** Avoid `any`; define interfaces in `libs/shared` or `core/models`. Validate all NestJS inputs with `class-validator` DTOs (`whitelist: true`, `forbidNonWhitelisted: true` — every frontend payload field MUST exist in the DTO).
- **Error Handling & UX:** Never use browser `alert()` or `confirm()` in Angular controllers; always inject `ToastService` for feedback and use in-app modals/bottom sheets.
- **Angular 21:** Standalone components only, Signals (`signal`, `computed`, `effect`) for state, `loadComponent` for all routes, and Atomic Design (`atoms/`, `molecules/`, `organisms/`) under `shared/components/`.
- **Anti-Patterns to Avoid:**
  - Never use `.single()` or `.maybeSingle()` on `patients` email filters in Supabase (historical duplicate emails cause HTTP 406/400); always use `.select()` and filter in code.
  - Never store long-running task state in Python in-memory dicts (serverless/multi-worker causes random `404 Task not found`).
  - Never use the deprecated `google-generativeai` package; always use `from google import genai` (`google-genai`).
- **Git & Versioning:**
  - **NEVER run `git push` automatically.** Stage and commit locally, then ask explicit permission to push.
  - Bump `PATIENT_VERSION` in `apps/frontend/src/app/version.ts` only for patient-facing/shared changes; bump `ADMIN_VERSION` only for admin-panel changes.

## 5. Critical Production Invariants
1. **Vercel Python Serverless:** NEVER delete or alter `api/index.py`, `api/requirements.txt`, or the `/api/:path* -> /api/index.py` rewrite in `vercel.json`. Render's `FLASK_API_URL` targets `https://clinical-nutrilev.vercel.app`; breaking this causes HTTP 405 in production.
2. **Cloudflare R2 Dual Manifest:** Uploading dish images to R2 (`nutrilev-patient-menus`, `dishes/<slug>.webp`) MUST update both `apps/frontend/src/app/shared/data/dish-images-manifest.ts` AND live remote `dishes/manifest.json` via `npm run sync:dishes-manifest` (preserving existing `aliases`). Never crop uploads from `/Users/orla09i/Desktop/new gemini nutrilev` unless explicitly asked.
3. **Google Calendar Color Rules:** Paid (`'2'` or `'7'`) → `'3'` (Lavender) on confirm; other → `'10'` (Sage) on confirm; cancelled → `'11'` (Tomato). Keep mirrored with `automation_nutrilev`.
4. **Gemini Rate Limits:** In `apps/api-python/services/ai_service.py`, cap retry waits at **10s** and immediately fall back to `gemini-3.1-flash-lite` to prevent 120s Render/Cloudflare timeouts.

## 6. Strict Scope Rule
- **Touch ONLY what was explicitly requested.** Never refactor unrelated files, alter desktop layouts when asked for mobile-only changes (or vice versa), or modify sibling views/routes outside the task scope.
- Detailed domain rules live in `.agents/rules/ui-ux.md` (loaded on frontend view/style files) and `.agents/rules/architecture.md` (loaded when adding/modifying modules, endpoints, or services).
