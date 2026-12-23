# Project Memory — Bike Mileage Calculator

> **Purpose:** Single source of truth for full project context across chats. Keep this file updated with a short summary after every completed task. **Never store passwords or secrets here.**

---

## 1. Project Overview
Full-stack **Bike Mileage, Maintenance & Daily Expense Tracker** mobile app (INR `₹`, km, Litres) using **Design #02 — OLED Carbon Racing** (`#050505` true black + `#a3e635` hyper-lime + tabular monospace metrics):
1. **Master Fuel Price & Alerts (`Master` tab):** Save default petrol rate (`₹/L`), configure dynamic daily expense reminder time (default `10:00 PM`, skip-if-logged-today toggle, test notification), monthly expense budget cap, and recurring monthly expense templates.
2. **Fuel & Mileage (`Fuel` tab):** Enter current odometer (km) + litres filled; rate auto-fills from Master. Log reserve hit to auto-calculate distance, mileage (`km/L`), cost per km (`₹/km`), and days lasted.
3. **Bike Maintenance (`Maint.` tab):** Track bike service, oil, tyres, brakes, chain, insurance, PUC, spares & repairs with **Month-wise** and **Overall** filters, month-wise trend strip, category breakdown, combined Fuel + Maintenance bike ownership cost, and next due reminders.
4. **Daily Expense Tracker (`Expenses` tab):** Track personal expenses/income with rich multi-filtering (month, today, 7 days, overall, custom date range, category, payment mode, type, min/max amount, `#tags`, keyword search, sort), 7-day bar chart, monthly budget progress bar, logging streak, and one-tap recurring expense logging.
5. **History (`History` tab):** Paginated, lazy-loaded list of active & completed fuel cycles + SQL-computed overall summary stats.

---

## 2. Tech Stack & Architecture
- **Frontend (`frontend/`):** Expo SDK ~58, Expo Router (`typedRoutes: true`), React 19.3, React Native 0.88.2, TypeScript ~6.0.3, `expo-updates` (OTA).
- **Backend (`backend/`):** Express 5 + TypeScript (`tsc` → `dist/`, dev via `tsx watch index.ts`), deployable to **Cloudflare Workers** via `worker.mjs` (`cloudflare:node` `httpServerHandler` + `nodejs_compat`).
- **Offline-First & Background Sync:** `expo-sqlite` (`services/localDb.ts`, `services/offlineQueries.ts`) + `@react-native-community/netinfo` (`services/syncEngine.ts`, `services/offlineApi.ts`). All reads & writes hit SQLite instantaneously with zero pull-to-refresh spinner (`RefreshControl` removed) and sync silently in the background via FIFO outbox + `client_uuid` idempotency + `/api/sync/bootstrap`.
- **Notifications:** `expo-notifications` + `@react-native-async-storage/async-storage` (`frontend/services/notifications.ts`) for dynamic local daily expense reminders (rolling 14-day schedule when "skip if logged today" is ON, or daily trigger when OFF; deep-links into Expenses quick-add). Requires one native APK rebuild (`build-android.yml`) to bundle `expo-notifications`, `expo-sqlite`, and `NetInfo`; future JS/logic changes update via OTA.
- **Database:** PostgreSQL — dual-runtime adapter in `backend/database/config.ts`:
  - Uses **`@neondatabase/serverless` (HTTP fetch)** when `DATABASE_URL` contains `neon.tech` (fixes Cloudflare Workers TCP proxy error).
  - Uses **`pg.Pool`** for local PostgreSQL (`prac_db`).
- **Auto-Migration:** `backend/database/migrate.ts` embeds idempotent SQL (`CREATE TABLE IF NOT EXISTS`, seed default row, `CREATE INDEX IF NOT EXISTS`). Runs on every local server restart (`startServer()`) and once per Cloudflare Worker isolate via `/api` middleware (`ensureMigrated()`).

---

## 3. Live URLs & Config (Public / Non-Secret)
- **GitHub Repo:** `https://github.com/ParmarMohitDeveloper/Mileage_Calculater_App.git` (`main` branch)
- **Cloudflare Worker Name:** `mileage-app-backend` (`keep_vars = true` in `backend/wrangler.toml`)
- **Cloudflare Worker URL:** `https://mileage-app-backend.mohitparmardeveloper.workers.dev`
- **Local Backend Port:** `3005` (Wi-Fi LAN IP previously used for local device testing: `192.168.1.14`)
- **EAS Account / Project:** `@parmar_mohit/frontend` (Project ID: `8bd54ab0-d659-4ca5-88cc-9fa48e5050c0`)
- **Android Package:** `com.parmar_mohit.frontend`
- **App Name:** `RideSpend`
- **CORS:** `ALLOWED_ORIGINS` is empty (not needed for native Android APK; only needed if a web app is hosted later).

---

## 4. Folder Structure
```text
Mileage Calculater/
├── .gitignore                 # Root gitignore protecting all .env, keys, caches
├── DEPLOYMENT.md              # Beginner-friendly deployment guide
├── memory.md                  # This context memory file
├── backend/
│   ├── .env                   # Local only (ignored): PORT, ALLOWED_ORIGINS, DATABASE_URL
│   ├── .env.example           # Safe template
│   ├── .gitignore
│   ├── controllers/
│   │   ├── fuelLogsController.ts
│   │   └── fuelSettingsController.ts
│   ├── database/
│   │   ├── config.ts          # Dual-runtime DB adapter (Neon HTTP + local pg)
│   │   ├── migrate.ts         # Idempotent auto-migrations (Node + Workers safe)
│   │   └── schema.sql         # Reference SQL kept in sync with migrate.ts
│   ├── routes/
│   │   ├── fuelLogsRoutes.ts
│   │   └── fuelSettingsRoutes.ts
│   ├── index.ts               # Express app, CORS, /api migrate middleware, startServer()
│   ├── worker.mjs             # Cloudflare Workers entry (cloudflare:node httpServerHandler)
│   ├── wrangler.toml          # name=mileage-app-backend, nodejs_compat, keep_vars=true
│   ├── tsconfig.json          # TS 7 compatible (no moduleResolution:node)
│   └── package.json           # build, typecheck, start, dev, deploy
└── frontend/
    ├── .env                   # Local only (ignored): EXPO_PUBLIC_API_URL
    ├── .env.example           # Safe template
    ├── .gitignore
    ├── .eas/workflows/
    │   ├── publish-update.yml # Auto OTA update to preview channel on push to main
    │   └── build-android.yml  # Manual (workflow_dispatch: {}) Android preview APK build
    ├── app/
    │   ├── (tabs)/
    │   │   ├── _layout.tsx    # 3 tabs: Log, History, Master
    │   │   ├── index.tsx      # Log screen (dashboard stats, active reserve logger, new refill form)
    │   │   ├── history.tsx    # History screen (SQL summary grid, lazy infinite-scroll FlatList)
    │   │   └── settings.tsx   # Master screen (update default ₹/L fuel price, API URL info)
    │   ├── _layout.tsx
    │   └── modal.tsx
    ├── assets/images/         # RideSpend Option 2 icon applied locally (unpushed)
    ├── services/api.ts        # Typed fetch wrapper using EXPO_PUBLIC_API_URL
    ├── types/fuel.ts          # Shared TypeScript interfaces
    ├── utils/mileage.ts       # Live preview math & INR/date formatters
    ├── app.json               # name="RideSpend", runtimeVersion=appVersion, #050505, expo-notifications
    ├── eas.json               # preview (apk, channel=preview), production (channel=production)
    └── package.json           # Includes expo-updates
```

---

## 5. Database Schema
- **`fuel_settings`** (single-row master, `id = 1` check): `id`, `price_per_litre` (`NUMERIC(10,2)` default `100.00`), `currency_symbol` (`'₹'`), `updated_at`.
- **`fuel_logs`**: `id`, `start_odometer_km`, `end_odometer_km`, `litres`, `price_per_litre`, `total_cost`, `distance_km`, `mileage_kmpl`, `cost_per_km`, `status` (`'active' | 'completed'`), `notes`, `filled_at`, `reserve_at`, `created_at`, `updated_at`.
- **Indexes:**
  - `idx_fuel_logs_status_filled_at (status, filled_at DESC, id DESC)`
  - `idx_fuel_logs_filled_at (filled_at DESC, id DESC)`

---

## 6. Backend API Endpoints
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/` | Health check (`{"message":"Mileage Calculator API is running"}`) |
| `GET` | `/api/settings/fuel-price` | Get master petrol price (SELECT fast-path) |
| `PUT` | `/api/settings/fuel-price` | Update master petrol price (`price_per_litre`, optional `currency_symbol`) |
| `GET` | `/api/logs/dashboard` | Single lightweight call: `settings`, `active_log`, `latest_completed`, `summary` |
| `GET` | `/api/logs` | Paginated list (`?limit=15&offset=0&status=`) + SQL-aggregated `summary` + `pagination` |
| `GET` | `/api/logs/active` | Latest active refill cycle |
| `POST` | `/api/logs/refill` | Create new active refill (auto-fills master price if omitted) |
| `PATCH` | `/api/logs/:id/reserve` | Complete cycle with `end_odometer_km`, compute `distance_km`, `mileage_kmpl`, `cost_per_km` |
| `DELETE` | `/api/logs/:id` | Delete a fuel log entry |

---

## 7. Known Notes / Pre-existing Issues
- `frontend`: `npx tsc --noEmit` reports **0 errors** in all custom files. 3 pre-existing errors remain in untouched Expo starter files: `components/ExternalLink.tsx`, `components/Themed.tsx`.
- **Environment variables:**
  - Backend secret `DATABASE_URL` must be set to the **Neon `postgresql://...neon.tech/...` URL** in Cloudflare Worker Settings (NOT `localhost`).
  - Frontend `EXPO_PUBLIC_API_URL` must be set in EAS `preview` environment (`https://mileage-app-backend.mohitparmardeveloper.workers.dev`).
- **EAS OTA vs APK:**
  - Pushing to `main` triggers `publish-update.yml` (OTA JS/UI updates only — does NOT rebuild APK).
  - Native changes (app name, icon, native packages) require running `eas workflow:run build-android.yml` inside `frontend/`.

---

## 8. Latest Pushed Release Notes (`main`)
- **App Name & Icon:** `RideSpend` + Option 2 (Fuel Drop + Wrench + ₹ on OLED Carbon) in `frontend/assets/images/*` and `frontend/app.json` (`adaptiveIcon.backgroundColor` & splash `backgroundColor`: `#050505`).
- **Features Included:** Design #02 (OLED Carbon Racing), Bike Maintenance (`Maint.` tab), Daily Expense Tracker (`Expenses` tab), Dynamic Daily Reminders (`expo-notifications`), Offline-First SQLite + silent background sync (`expo-sqlite`, `NetInfo`), and native refresh UX (no pull-to-refresh spinner).
- **Important Deploy Reminder:** Deploy `backend/` (`npm run deploy` / Cloudflare Workers) and trigger one `eas workflow:run build-android.yml` APK build so native modules (`expo-notifications`, `expo-sqlite`, `NetInfo`) + `RideSpend` name/icon are bundled.

---

## 9. Task Log
- Converted backend from JS to TypeScript (`index.ts`, `database/config.ts`, `tsconfig.json`, `tsx` dev scripts).
- Configured `backend/worker.mjs` with `cloudflare:node` (`httpServerHandler`) and `nodejs_compat` in `wrangler.toml`.
- Split root `.env` into `backend/.env` and `frontend/.env` (`EXPO_PUBLIC_API_URL`); wired `ALLOWED_ORIGINS` into CORS.
- Built full Bike Mileage Calculator (DB schema, REST API controllers/routes, 3-tab Expo Router UI in INR `₹`).
- Fixed local DB connection (applied schema to `prac_db`) and updated local `frontend/.env` to Wi-Fi LAN IP.
- Added idempotent auto-migration (`migrate.ts`) for Node & Cloudflare Workers, SQL-level summary aggregation, `GET /api/logs/dashboard`, pagination, and lazy-loaded infinite scroll `FlatList` in History.
- Hardened `.gitignore` files (root, backend, frontend) and added `.env.example` templates.
- Fixed embedded `frontend/.git` repo issue so full frontend source is tracked on GitHub.
- Added `keep_vars = true` to `backend/wrangler.toml` and pushed (`d0cbb42`).
- Created beginner-friendly `DEPLOYMENT.md`.
- Fixed Cloudflare Workers `"proxy request failed, cannot connect to the specified address"` by switching Neon queries to `@neondatabase/serverless` over HTTP (`09ffd78`).
- Renamed app from `frontend` to `Mileage Calculator`, added `runtimeVersion`, `channel: "preview"`, `expo-updates` (`7c61751`), and EAS Workflows (`publish-update.yml`, `build-android.yml` with `workflow_dispatch: {}` fix `d23d568`).
- Generated 10 custom 1024×1024 app icons; user chose **Icon #3 (Classic Bold Petrol Pump)**; applied locally to assets + `app.json` (not pushed).
- Implemented Bike Maintenance module (`maintenance_logs` table, `/api/maintenance` REST API, `maintenance.tsx` with Month-wise & Overall filters, category split, combined Fuel + Maintenance cost, and upcoming service alerts).
- Implemented Daily Expense Tracker module (`daily_expenses`, `expense_budgets`, `recurring_expenses` tables, `/api/expenses` REST API, `expenses.tsx` with comprehensive multi-filters, 7-day chart, budget bar, streak, and recurring templates).
- Added dynamic daily expense reminders (`services/notifications.ts` via `expo-notifications` + `AsyncStorage`, configurable time in Master, skip-if-logged-today, test notification, deep-link to Expenses).
- Applied **Design #02 — OLED Carbon Racing** (`constants/designTokens.ts`) across all 5 tabs (`Fuel`, `Maint.`, `Expenses`, `History`, `Master`); left Icon #3 untouched locally per user instruction.
- Added Offline-First Mode (`expo-sqlite` + `@react-native-community/netinfo` + `client_uuid` idempotency + `/api/sync/bootstrap` + FIFO outbox + silent background sync), removed web-style pull-to-refresh `RefreshControl`, and updated app name to `RideSpend` with Option 2 icon locally (not pushed).
