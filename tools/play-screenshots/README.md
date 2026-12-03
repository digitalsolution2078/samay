# Play Store screenshots

Renders the real mobile app code (React Native Web) against a local API with sample data, then frames each
capture into a 1080×1920 store image with EN + NE captions. Output: `docs/play-store/screenshots/`.

Native-only storage (`expo-sqlite`) is swapped for `src/platform/sqliteStorage.web.ts` in web builds; nothing
else differs from the Android/iOS app.

```bash
# 1. Local API on :4000 with the dev database (see apps/api/README), then sample data (local DB only):
npx tsx tools/play-screenshots/seed.ts
# 2. Web build of the app, pointed at the same-origin proxy:
cd apps/mobile && EXPO_PUBLIC_API_URL=http://localhost:8099 CI=1 npx expo export --platform web --output-dir /tmp/samay-web && cd ../..
# 3. Serve it (static files + /v1 proxy to :4000):
node tools/play-screenshots/serve-web.cjs /tmp/samay-web &
# 4. Capture (412×915 @2.625) and frame:
mkdir -p /tmp/samay-shots && node tools/play-screenshots/shoot.cjs /tmp/samay-shots
cd /tmp/samay-shots && node /path/to/samay/tools/play-screenshots/frame-shots.cjs /path/to/samay/tools/play-screenshots/manifest.json /path/to/samay/docs/play-store/screenshots
```

Notes
- `shoot.cjs` never taps Check in/Check out: those buttons record real attendance in one tap.
- Play Store rejects images with an aspect ratio above 2:1, so upload the framed 1080×1920 files, not raw 1080×2400 captures.
- Keep captions short (≈22 characters) so they stay on one line.
