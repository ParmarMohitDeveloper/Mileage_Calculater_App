# Deployment Guide (Easy Step-by-Step)

This guide explains how to deploy your **Bike Mileage Calculator** app in simple English.

Your project has **3 parts**:
1. **Database (Neon PostgreSQL)** — stores your fuel price and mileage history in the cloud.
2. **Backend (Cloudflare Workers)** — runs your Express API (`https://mileage-app-backend.mohitparmardeveloper.workers.dev`).
3. **Frontend (Expo / EAS Build)** — turns your React Native code into an Android `.apk` file you can install on your phone.

> **Important:** Never put passwords or `.env` files on GitHub. Always use Cloudflare Secrets (for backend) and EAS Environment Variables (for frontend).

---

## Part 1: Database (Neon PostgreSQL)

1. Go to [neon.tech](https://neon.tech) and create a free account.
2. Click **New Project** and give it a name (for example: `mileage-calculator`).
3. Copy the **Connection String** (it starts with `postgresql://` and ends with `?sslmode=require`).
4. **No manual SQL needed!** Your backend automatically creates the `fuel_settings` and `fuel_logs` tables on the first API request using `backend/database/migrate.ts`.

---

## Part 2: Backend (Cloudflare Workers)

Your backend is already set up in `backend/wrangler.toml` and `backend/worker.mjs`.
Because `keep_vars = true` is set in `wrangler.toml`, your dashboard secrets stay safe every time you deploy.

### Deploy from PowerShell
```powershell
cd "E:\Sys Arc\Mileage Calculater\backend"

# 1. Login to Cloudflare (only needed once)
npx wrangler login

# 2. Save your Neon database URL as a secret (only needed once)
npx wrangler secret put DATABASE_URL
# Paste your Neon connection string and press Enter

# 3. Deploy your backend
npm run deploy
```

### Check if Backend is Working
Open these links in your browser:
- Root check: `https://mileage-app-backend.mohitparmardeveloper.workers.dev/`
  - Should show: `{"message":"Mileage Calculator API is running"}`
- Database check: `https://mileage-app-backend.mohitparmardeveloper.workers.dev/api/settings/fuel-price`
  - Should show: `{"id":1,"price_per_litre":100,"currency_symbol":"₹",...}`

*(If you connected GitHub to Cloudflare Dashboard, pushing to `main` will auto-deploy your backend too.)*

---

## Part 3: Frontend (Android APK with EAS Build)

Because this is an **Expo (React Native)** mobile app, we use **EAS (Expo Application Services)** to build the Android `.apk` file in the cloud. You do **not** need Android Studio on your PC.

### What is `eas.json`?
`eas.json` tells Expo *how* to build your app.
- `preview` profile = creates a normal **`.apk`** file that you can download and install directly on your phone.
- `production` profile = used later if you want to upload to Google Play Store.

### Step 1: Open PowerShell in `frontend`
```powershell
cd "E:\Sys Arc\Mileage Calculater\frontend"
```

### Step 2: Install EAS CLI & Login (only needed once)
```powershell
npm install -g eas-cli
eas login
```

### Step 3: Link your project to Expo (only needed once)
```powershell
eas build:configure
```
- Choose your account (`parmar_mohit`).
- Choose **yes** to create/link the project.
- Choose **All** platforms.
- This creates `eas.json`.

### Step 4: Save your Backend URL on EAS (VERY IMPORTANT)
Your `frontend/.env` file is ignored by Git, so EAS **cannot** see it.
You must tell EAS your live backend URL so your phone app knows where to connect:

```powershell
eas env:create --name EXPO_PUBLIC_API_URL --value https://mileage-app-backend.mohitparmardeveloper.workers.dev --environment preview --visibility plaintext
```

### Step 5: Build the Android `.apk`
```powershell
eas build --platform android --profile preview
```

### What to answer during the build:
1. **Android application id?**
   - Type `com.parmarmohit.mileagecalculator` and press **Enter**.
   - This is just a unique ID for Android (lowercase letters and dots only).
2. **Generate a new Android Keystore?**
   - Press **Enter** (`yes`).
   - Expo creates and saves the signing key safely in your Expo account.

### Step 6: Install the App on Your Phone
1. Wait **5–10 minutes** while Expo builds your app in the cloud.
2. When it finishes, you will see a **link** and a **QR code**.
3. Open that link or scan the QR code on your Android phone.
4. Tap **Download** → open the `.apk` file → tap **Install**.
   - If Android warns about "unknown apps", allow your browser to install it.
5. Open the app — it is now connected to your live Cloudflare Worker backend!

---

## How to Update the App Later

### When you change **Backend** code:
1. Push to `main` on GitHub (or run `npm run deploy` inside `backend/`).
2. **No new APK needed!** Your phone app automatically uses the updated API.

### When you change **Frontend** code (screens, buttons, colors, etc.):
```powershell
cd "E:\Sys Arc\Mileage Calculater\frontend"
eas build --platform android --profile preview
```
Download and install the new `.apk` on your phone.

### When you change your **Backend URL**:
1. Update the env var on Expo:
   ```powershell
   eas env:update --name EXPO_PUBLIC_API_URL --value https://YOUR-NEW-URL --environment preview --visibility plaintext
   ```
   (or edit it on [expo.dev](https://expo.dev) → Your Project → Environment Variables).
2. Rebuild the `.apk` with `eas build --platform android --profile preview`.

---

## Quick Troubleshooting

| Problem | Fix |
|---|---|
| App says **"Cannot reach backend"** | Make sure `EXPO_PUBLIC_API_URL` is set in EAS `preview` environment (not just local `.env`), then rebuild the `.apk`. |
| Backend returns **`500 Internal Server Error`** | Check that `DATABASE_URL` is set as a Secret in Cloudflare Worker settings and that your Neon database is active. |
| Want to test locally on phone (Expo Go) | Put your PC's Wi-Fi IP in `frontend/.env` (like `http://192.168.1.14:3005`), then run `npx expo start -c`. |
| Changed `.env` locally but app still uses old URL | Always restart Expo with `-c` to clear cache: `npx expo start -c`. |
