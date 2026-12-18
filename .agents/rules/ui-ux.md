---
trigger: glob
globs: apps/frontend/src/**/*.{html,css,scss,ts}
description: Clinical Nutrilev UI/UX design tokens, typography, mobile-first layout, dark mode, and client-side PDF generation rules.
---

# Clinical Nutrilev — UI/UX & Styling Rules

## 1. Design Token System (Source: `apps/frontend/src/theme.scss` & `tailwind.config.js`)
Never hardcode generic Tailwind colors (`bg-pink-500`, `bg-gray-100`, `text-slate-900`) when a Nutrilev token exists. The app uses a **2-axis theme system** (`Light / Dark` via `:root.dark` × `Accent Palette`: default Rosa Nutrilev, `[data-accent="sage"]`, `[data-accent="lavender"]`) backed by RGB triplets so Tailwind opacity modifiers (`/10`, `/20`) work seamlessly.

### Core Tailwind & CSS Tokens
| Purpose | Tailwind Class | CSS Variable | Light Default | Dark Default |
| :--- | :--- | :--- | :--- | :--- |
| Primary Accent (text/borders) | `text-nutri-rose`, `border-nutri-rose` | `--nutri-rose` | `#D81B60` | `#F48FB1` |
| Solid Accent Fill (white text) | `bg-nutri-rose-solid` | `--nutri-accent-solid` | `#D81B60` | `#E11D62` |
| Soft / Tinted Accents | `bg-nutri-rose-soft`, `bg-nutri-rose-extra` | `--nutri-rose-soft` / `-extra` | `#FFD1DC` / `#FFF0F5` | `#FCE4EC` / `#221E26` |
| Page Canvas | `bg-nutri-bg` | `--nutri-bg` | `#FAF9F6` (Warm White) | `#0F0F12` |
| Card / Modal Surface | `bg-nutri-surface` | `--nutri-surface` | `#FFFFFF` | `#18181D` |
| Pill / Inset Surface | `bg-nutri-surface-elevated` | `--nutri-surface-elevated` | `#F4F3EF` | `#23232A` |
| Primary / Muted Text | `text-nutri-text`, `text-nutri-muted` | `--nutri-text` / `--nutri-muted` | `#18181B` / `#64748B` | `#F1F5F9` / `#94A3B8` |
| Hairline Border | `border-nutri-border/10` | `--nutri-border` | `rgb(15 23 42 / 0.08)` | `rgb(255 255 255 / ...)` |

### Semantic & Brand Accents (WCAG AA ≥ 4.5:1)
- **Positive:** `var(--positive)` (`#047857` light / `#34D399` dark) with `var(--positive-soft)`.
- **Attention:** `var(--attention)` (`#B45309` light / `#FBBF24` dark) with `var(--attention-soft)`.
- **Brand:** `var(--brand)` (`#C81E57` light / `#E11D62` dark) with `var(--brand-soft)`.
- **Accent Gradient:** `linear-gradient(135deg, var(--nutri-gradient-from), var(--nutri-gradient-to))` (`#D81B60` → `#FF7043` in Clásico light; auto-adapts in Salvia, Lavanda, and Dark).
- **Hero Surface:** `var(--nutri-hero-mesh)` for subtle warm greeting/hero cards.

## 2. Typography, Radii, Shadows & Components
- **Fonts (`apps/frontend/src/index.html`):**
  - `Inter` — primary UI sans-serif (`font-sans`).
  - `Fraunces` (600/700) — editorial display serif reserved for hero clinical metrics and shareable summary cards.
  - `Material Symbols Rounded` — icons via `app-a-icon` (`shared/components/atoms/icon`) or `app-a-portal-icon`.
- **Radii & Shadows (`tailwind.config.js`):**
  - Prefer `rounded-2xl`, `rounded-3xl`, `rounded-4xl` (`2rem`), `rounded-5xl` (`3rem`), and `rounded-full` for pills.
  - Shadows: `shadow-nutri`, `shadow-pink-soft`, `shadow-card-mobile`, `shadow-sheet`, plus `--nutri-card-shadow` / `--nutri-card-shadow-hover`.
- **Component Libraries:** Reuse existing Atomic Design primitives (`app-a-button`, `app-a-badge`, `app-a-icon`, `app-a-input`, `app-a-select`, `app-m-bottom-sheet`, `app-m-stat-card`, `app-m-search-input`, `app-m-dish-image`) and Angular Material 21 (`@angular/material`, `@angular/cdk`) before creating new controls.
- **Styling Location:** Use Tailwind utility classes for layout, spacing, and typography. Keep component `.css` files strictly for complex keyframes, custom gradients, or sticky/scroll mechanics.

## 3. Mobile-First & Overlap-Prevention Rules
Design and verify for mobile first (`390×844` viewport) without regressing desktop (`md:` / `lg:` breakpoints):
- **Sticky & Bottom Dock Clearance:**
  - The patient portal has a fixed top header, optional sticky sub-tabs, and a floating bottom navigation dock. Always account for `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)` plus sufficient `pb-24` / `pb-28` bottom padding so the last item is never hidden behind the bottom dock.
  - When stacking sticky bars (e.g., header + filter/meal bar), explicitly coordinate `top` offsets, `z-index` layers, and `scroll-margin-top` so elements never overlap or clip pills/tabs during scroll.
  - Never put `overflow-x: hidden` or `overflow: hidden` on an ancestor of a `position: sticky` element (it breaks stickiness); use `overflow-x: clip` if horizontal clipping is required.
- **Touch Targets & Density:** Interactive controls must be at least `44×44px` (or comfortably padded pills/rows). On mobile admin/patient lists, maximize information density using 2-column grids for short metrics and compact rows rather than oversized full-width cards with empty vertical space.
- **Responsive Isolation:** When asked to adjust mobile views only, scope all changes strictly under mobile classes/media queries (`max-md:`, `md:hidden`, `@media (max-width: 767px)`) so desktop tables and layouts remain untouched.
- **Horizontal Scroll Rails:** Any horizontally scrollable pill/tab strip must include trailing `padding-right` (`pr-4` / `pr-6`) so the rightmost active tab never clips against the screen edge.

## 4. Anti-Generic-AI Visual Standards
- **No Generic Aesthetics:** Avoid neon purple/indigo SaaS gradients, heavy drop shadows, cluttered multi-badge explosions, or decorative corner icons on every card.
- **Subtlety & Hierarchy:** Keep primary action pills and card states cohesive with the active theme (`--nutri-rose`, `--nutri-hero-mesh`, `--positive-soft`, `--attention-soft`) so one loud element does not overpower the clinical content.
- **Dark Mode Parity:** Every new surface, border, badge, and text color MUST maintain WCAG AA contrast (≥ 4.5:1) in both Light and `:root.dark` across all 3 accent palettes (Clásico, Salvia, Lavanda).
- **Feedback:** Never call `window.alert()` or `window.confirm()`. Always use `ToastService` and `app-m-bottom-sheet` / modal confirmation.

## 5. Client-Side PDF Generation Rules
- **Dynamic Imports:** Always generate PDFs client-side with `await import('html-to-image')` and `await import('jspdf')` to keep initial bundle sizes small. Never rely on `window.print()` for mobile exports.
- **Zero-Blank Capture Wrapper:** Never move the print container off-screen with `left: -9999px`. Wrap the capture target in a fixed `0×0` parent with `overflow: hidden; z-index: -9999` while keeping the child visible at `opacity: 1`.
- **No-Cut Category Pagination:** Render and capture the header and each category block separately, measure each block in millimeters, and push full categories to a new page whenever `y + heightMm > 265`.
