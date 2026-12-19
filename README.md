# MelodySphere

**Ad-Free Music Discovery, High-Quality Streaming, Synced Lyrics, Free MP3 Downloads & Android App**

[![Live App](https://img.shields.io/badge/Live%20App-Vercel-00f2fe?style=for-the-badge&logo=vercel&logoColor=white)](https://music-player-beta-eight-63.vercel.app)
[![Download APK](https://img.shields.io/badge/Android%20APK-Download-34d399?style=for-the-badge&logo=android&logoColor=white)](https://github.com/asifraza-776/music-player/releases/download/apk-latest/MelodySphere.apk)
[![Build Android APK](https://github.com/asifraza-776/music-player/actions/workflows/android-apk.yml/badge.svg)](https://github.com/asifraza-776/music-player/actions/workflows/android-apk.yml)

---

## Download & Install

- **Web App / PWA (Mobile & Desktop):** [Open MelodySphere Web App (PWA)](https://music-player-beta-eight-63.vercel.app) — open in Chrome, Edge, or Safari and tap **Install -> Install Web App (PWA)**
- **Android App (`.apk`):** [Download MelodySphere.apk](https://github.com/asifraza-776/music-player/releases/download/apk-latest/MelodySphere.apk) — standalone Android APK with lock-screen media controls & 1-tap Google Sign-In

---

## Features

- **Fast HD Streaming & Search:** Smart multi-source search across Tracks, Artists, Albums, Playlists, Drama OSTs, Bhojpuri, and Hindi/Global hits with server-side stream caching and next-track prefetching.
- **Free MP3 Song Download & Offline Mode:** Download supported tracks as `.mp3` files or save them directly inside browser Cache Storage for offline playback.
- **Live Synced Lyrics & Party Mode:** Real-time scrolling lyrics with tap-to-seek and a full-screen visualizer Party Mode.
- **24/7 Live FM Radio & Song Radio:** Instant artist/song radio queue generation and live streaming Desi & Lo-Fi radio stations.
- **Now Playing Experience:** Dynamic ambient glow, live beat visualizer, 5-band Equalizer presets (`Normal`, `Bass Boost`, `Vocal Clear`, `Lo-Fi Warm`, `Club / Party`), playback speed control, sleep timer, and direct YouTube links.
- **Charts & MelodySphere Wrapped:** Live Top 25 Viral Songs (India, Global, Bhojpuri, Punjabi, Drama OSTs), Top Artists, and a shareable canvas-generated *MelodySphere Wrapped* story card.
- **Cloud Sync & Auth (Supabase):**
  - Guest Mode (zero sign-up required)
  - Email + Password Sign Up / Login with Show/Hide Password toggle
  - **Forgot Password?** email reset & **Set New Password** recovery
  - **Continue with Google** (with 1-tap Chrome Custom Tabs + deep-link callback inside the Android APK)
- **Android APK & Web PWA:**
  - Install modal offering both **Download Android App (`.apk`)** and **Install Web App (PWA)**
  - Native Android `MediaPlaybackService` for lock-screen & notification media controls and wake-lock stability
- **Problem Reporting & Analytics:** Built-in *Report a Problem* modal and Supabase tracking for visits, active time spent, listening history, and user libraries.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React 19, Vite 8, CSS3 Glassmorphism + 4 Themes (`cyber`, `emerald`, `amoled`, `gold`) |
| **Backend** | Node.js, Express 5 (`server.js`) |
| **Database & Auth** | Supabase (PostgreSQL + Row Level Security + Google & Email Auth) |
| **Mobile App** | Capacitor 8 Android (`MediaPlaybackService`, Chrome Custom Tabs OAuth, Deep Links) |
| **Audio Tools** | Shazam Audio Recognition (`shazam-api`, `@ffmpeg-installer/ffmpeg`), Web Audio EQ |
| **Hosting & CI/CD** | Vercel (Web + Serverless API), GitHub Actions (Automated Android APK Releases) |

---

## Project Structure

```text
├── android/                  # Capacitor native Android project (MediaPlaybackService, MainActivity)
├── .github/workflows/        # GitHub Actions workflow to build & release MelodySphere.apk
├── public/                   # Static assets, PWA manifest, service-worker.js, style.css
├── src/
│   ├── components/           # Header, Explore, Search, Charts, Library, Player, Modals
│   ├── context/              # AuthContext, LibraryContext, PlayerContext, UIContext
│   └── utils/                # Offline cache & track matching helpers
├── server.js                 # Express backend & API routes (/api/saavn/*, /api/user/*, /api/report)
├── supabase_schema.sql       # Clean 4-table PostgreSQL schema + admin views
├── capacitor.config.json     # Capacitor config pointing to production web app
└── vercel.json               # Vercel build & routing configuration
```

---

## Local Setup

1. **Clone & install dependencies**
   ```bash
   git clone https://github.com/asifraza-776/music-player.git
   cd music-player
   npm install
   ```

2. **Configure environment variables (`.env`)**
   ```env
   SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_ANON_KEY=your_publishable_or_anon_key
   SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
   PORT=3001
   ```

3. **Initialize Supabase Database**
   - Open your **Supabase Dashboard -> SQL Editor** and run [`supabase_schema.sql`](./supabase_schema.sql) to create the 4 tables (`user_profiles`, `user_libraries`, `listening_history`, `problem_reports`) and 2 readable admin views (`admin_users_summary`, `admin_songs_feed`).
   - *(Optional)* Under **Authentication -> URL Configuration -> Redirect URLs**, add `http://localhost:3001`, your Vercel URL, and `com.melodysphere.app://auth-callback`.

4. **Build & Run**
   ```bash
   npm run build
   npm start
   ```
   Open `http://localhost:3001/` in your browser.

---

## Android APK Build

- **Download Latest Pre-built APK:** [`MelodySphere.apk`](https://github.com/asifraza-776/music-player/releases/download/apk-latest/MelodySphere.apk)
- **Sync & Open in Android Studio:**
  ```bash
  npm run cap:sync
  npm run cap:open
  ```
- **Cloud Build:** Pushing changes under `android/` or `capacitor.config.json` to `main` (or triggering **Build MelodySphere Android APK** manually in GitHub Actions) automatically builds and updates the `apk-latest` GitHub Release.
