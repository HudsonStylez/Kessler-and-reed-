# Deployment Guide — Kessler & Reed Dispatch Tracking Portal

This document covers production build, environment setup, Firebase & Google Maps Platform configuration, Admin Terminal access, and deployment options.

---

## 1. Prerequisites

- **Node.js** `20+` (or `22+`)
- **Firebase Project** configured in `firebase-applet-config.json` (Firestore + Google Authentication enabled)
- **Google Maps Platform API Key** stored as `VITE_GOOGLE_MAPS_API_KEY`

### Required Google Maps Platform APIs
Enable the following APIs on your Google Cloud project before deploying:
1. **Maps JavaScript API** (3D Vector Maps, Satellite Hybrid Tiles, Advanced Markers, Traffic Layer)
2. **Map Tiles API** (Photorealistic 3D Tiles via `maps3d`)
3. **Routes API** (`Route.computeRoutes` overland highway pathing)
4. **Street View Static / JS Panorama API** (360° road view)
5. **Places API (New)** (`Place.searchByText` for delivery address resolution)

### Restrict Your Google Maps API Key
Before sharing your live production URL, restrict `VITE_GOOGLE_MAPS_API_KEY` in Google Cloud Console:
- **Application restrictions**: `HTTP referrers (websites)` — add your production domain(s), e.g.:
  - `https://your-domain.com/*`
  - `https://*.web.app/*`
  - `https://*.run.app/*`
- **API restrictions**: Limit key strictly to the 5 APIs listed above.

---

## 2. Environment Variables

Configure environment secrets in your hosting platform or AI Studio **Settings → Secrets** (never commit real secrets to source control):

```env
VITE_GOOGLE_MAPS_API_KEY="YOUR_RESTRICTED_BROWSER_MAPS_KEY"
```

*(Firebase configuration is already read cleanly from `firebase-applet-config.json`.)*

---

## 3. Hidden Operator Terminal & Passcode Access

Admin customization is completely separated from the customer-facing navigation:
1. Scroll to the **bottom footer** of the homepage.
2. Click the **Google** emblem badge **10 times** sequentially.
3. The **Dispatch Terminal** modal opens. Enter the default initial passcode (`55555`) to unlock the Admin Console.
4. Once inside the Admin Console:
   - Open **Admin Settings & HQ** to customize the Berlin HQ branding, US branch descriptions, and change the terminal passcode.
   - Sign in with your verified Google Admin account (`capitalone.offcl@gmail.com`) to create/update shipments in Firestore, post road updates/photos, modify clearance fees, and sync custom terminal passcodes across devices.
   - Click **Lock & Return to Tracking** in the header whenever finished to return cleanly to the customer portal.

---

## 4. Deploy Firestore Security Rules

Whenever `firestore.rules` changes, validate and deploy rules to your Firebase project:

```bash
# 1. Lint security rules
npx eslint firestore.rules

# 2. Deploy rules with Firebase CLI
npx firebase-tools deploy --only firestore:rules --project gen-lang-client-0789775357
```

*(In Google Cloud / Firebase Console, also ensure your production domain is added under **Firebase Authentication → Settings → Authorized domains** so Google Sign-In popups work on your custom domain.)*

---

## 5. Build & Deploy Web Application

### A. Build Static Production Bundle
```bash
npm install
npm run lint
npm run build
```
This outputs the optimized production bundle (including `dist/src/assets/...` copied automatically by `vite.config.ts`) into `/dist`.

### B. Deploy via Google AI Studio (Recommended)
Click **Publish / Deploy** directly in the AI Studio workspace header. AI Studio injects `VITE_GOOGLE_MAPS_API_KEY`, builds with `npm run build`, and hosts the app on Cloud Run automatically.

### C. Deploy via Firebase Hosting
```bash
npm run build
npx firebase-tools init hosting   # set public directory to "dist", configure as single-page app (rewrite all URLs to /index.html)
npx firebase-tools deploy --only hosting --project gen-lang-client-0789775357
```

### D. Deploy via Vercel
1. Ensure `vercel.json` (included in the root directory) is committed alongside your project files.
2. Import the repository in **Vercel** (Framework Preset: **Vite**, Build Command: `npm run build`, Output Directory: `dist`).
3. In **Vercel Project Settings → Environment Variables**, add:
   - `VITE_GOOGLE_MAPS_API_KEY` = your Google Maps Platform browser key.
4. Deploy the project, then enable Google Sign-In & authorize your Vercel domain in **Firebase Console** (`https://console.firebase.google.com/`):
   - Make sure you select project **`gen-lang-client-0789775357`** (this exact project ID is bound in `firebase-applet-config.json`).
   - Go to **Build → Authentication** (click **Get started** if not yet initialized) → **Sign-in method** → click **Google** → toggle **Enable**, set your support email, and click **Save**.
   - Next, click **Settings** (top tab inside **Authentication**) → **Authorized domains** → **Add domain** and add `dispatch-automation.vercel.app` (as well as `kesslerandreed-ht92taf3l-tailong1.vercel.app` and any custom domain).
   - Also add `https://dispatch-automation.vercel.app/*` and `https://*.vercel.app/*` under **Google Cloud Console → APIs & Services → Credentials → HTTP referrers** if your `VITE_GOOGLE_MAPS_API_KEY` is domain-restricted.

### E. Deploy via Google Cloud Run (Containerized Static Nginx / Caddy)
Serve `/dist` with SPA fallback (`try_files $uri /index.html;`) on port `8080` or `3000`, passing `--set-env-vars` / build arg `VITE_GOOGLE_MAPS_API_KEY` at Vite build time so Vite embeds the browser key into `dist`.

---

## 6. Pre-Deployment Verification Checklist
- [ ] `npm run lint` passes with 0 TypeScript errors
- [ ] `npm run build` succeeds cleanly and outputs `/dist`
- [ ] `npx eslint firestore.rules` passes with 0 vulnerabilities
- [ ] `VITE_GOOGLE_MAPS_API_KEY` set in Vercel / hosting environment variables
- [ ] Production `.vercel.app` / custom domain added to **Google Cloud API Key HTTP Referrers** and **Firebase Auth Authorized Domains**
- [ ] Default terminal passcode (`55555`) updated in **Admin Settings & HQ** after first login
