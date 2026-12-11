# DeepWork-ID

Focus timer and ambient soundboard built as an offline-capable web app and Android WebView APK with background focus service support.

## Run locally

Serve the root directory over HTTP:

```bash
python3 -m http.server 8080
```

Open `http://localhost:8080`.

## Android APK build

The Android project lives in `android/` (with `FocusService.java` for persistent focus sessions) and builds via `.github/workflows/build-apk.yml`.

```bash
cd android && ./gradlew assembleDebug
```

## Structure

- `index.html`, `styles.css`, `app.js` — Focus timer and ambient soundboard UI
- `PRD.md` — Product requirements document
- `fonts/` — Locally bundled `.woff2` typography
- `android/` — Android WebView wrapper, foreground `FocusService`, and synced assets
