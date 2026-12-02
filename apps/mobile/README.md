# SAMAY — employee mobile app (`@samay/mobile`)

SAMAY — A Hajiri App (समय — हाजिरी एप), by Digital Solution Pvt. Ltd. Android + iOS app for employees:
check in / out with a fresh GPS fix (and office QR when required), offline queue with idempotent sync,
attendance history in BS (default) or AD, leave, ID card, SOS. English + Nepali throughout.

> **Status: built and bundled, NOT yet run on a device.** The JS bundle compiles for Android and iOS, the
> TypeScript type-check passes and the pure logic is unit-tested (see *Verification*). Nothing has been run on a
> physical phone or emulator from this repository yet — use the QA checklist below before any release.

## Stack

| | Version |
|---|---|
| Expo SDK | 58 (`expo@~58.1.0`) — versions of every native module pinned to `expo/bundledNativeModules.json` |
| React Native / React | 0.88.1 / 19.3.0 |
| Navigation | `expo-router` (stack + JS bottom tabs: Home, Attendance, Leave, Profile) |
| Native modules | `expo-location` (foreground only), `expo-camera` (QR), `expo-secure-store` (session token), `expo-sqlite` + SQLCipher (offline queue), `expo-crypto`, `expo-localization`, `expo-device`, `expo-application`, `@react-native-community/netinfo`, `react-native-svg`, `react-native-qrcode-svg`, `expo-build-properties` (release config) |
| Shared domain | `@samay/core` (workspace): BS/AD calendar, NPT time formatting, Devanagari digits, i18n catalogs, attendance state machine, geofence maths, design tokens, phone normalisation |

## Placeholders to confirm before store submission

- **Android `applicationId` / iOS `bundleIdentifier`:** `com.digitalsolutionnepal.samay` (in `app.config.ts`) — placeholder, confirm ownership/naming.
- **EAS project id:** run `eas init` (adds `extra.eas.projectId`).
- **Brand colours / logo:** the palette in `packages/core/src/design/tokens.ts` is PROVISIONAL; the SAMAY mark in `assets/brand/` is an original placeholder (clock face whose hands form a check mark). Replace both when the official brand is confirmed, then run `pnpm icons`.
- **API URL per build profile** in `eas.json` (`example.invalid` hosts are placeholders).

## Project layout

```
app/                      expo-router screens
  _layout.tsx             providers (App → Sync → Today) + stack
  index.tsx               gate: onboarding → sign-in → join org → tabs
  onboarding.tsx          language / calendar / time format (before sign-in)
  sign-in.tsx             phone OTP (+977 default) or email/password
  join-org.tsx            join by organization code (admin approval) — org creation is web-only
  join.tsx                deep link samay://join?invite=<token>
  (tabs)/index.tsx        Home: clock, dates, state, ONE contextual button, break, timeline, sync badge
  (tabs)/attendance.tsx   month history (BS/AD), status chips, correction requests
  (tabs)/leave.tsx        balances, my requests, cancel
  (tabs)/profile.tsx      profile, links, sign out
  check-in.tsx            permission explainer → fresh fix → QR → submit / queue → result + recovery
  correction.tsx, leave-request.tsx, id-card.tsx, settings.tsx, notifications.tsx,
  sessions.tsx, help.tsx, sos.tsx, offline-records.tsx
src/
  api/                    typed API client (pure) + wire types
  offline/queue.ts        offline queue (pure; storage injected)
  offline/sync.ts         sync manager (pure; transport injected)
  attendance/             error-code mapping, online-or-queue submit, timeline/state projection (pure)
  location/fix.ts         fresh-fix acquisition policy + geofence preview (pure)
  calendar/grid.ts        BS/AD month grids (pure)
  lib/format.ts           prefs-driven formatting on @samay/core (pure)
  i18n/                   core catalogs + mobile extras (`extra.ts`, EN + NE for every key)
  platform/               Expo adapters: SecureStore, SQLite(SQLCipher), location, device id
  state/                  React providers (app/session/prefs, sync, today)
  ui/                     small UI kit on the shared design tokens, icons, date picker
test/                     Vitest unit tests for the pure modules
assets/brand/             SVG sources + generated PNG icons/splash
scripts/generate-icons.mjs  SVG → PNG (sharp)
```

## Running it

```bash
pnpm install                                  # from the repo root
cp apps/mobile/.env.example apps/mobile/.env  # set EXPO_PUBLIC_API_URL (use your LAN IP on a phone)
pnpm --filter @samay/api dev                  # API on :4000 (needs PostgreSQL, see apps/api)
```

### Development build (recommended)

The app uses native config that Expo Go cannot apply (SQLCipher, blocked Android permissions, custom Info.plist
strings, the `samay://` scheme). Use a development build:

```bash
cd apps/mobile
npx expo prebuild                 # generates android/ and ios/ (git-ignored)
npx expo run:android              # or: npx expo run:ios  (macOS + Xcode)
# — or in the cloud —
npm i -g eas-cli && eas login && eas init
eas build --profile development --platform android   # installable APK/AAB with the dev client
eas build --profile development --platform ios       # needs an Apple developer account; register devices with `eas device:create`
npx expo start --dev-client
```

Expo Go may start the JS, but SQLCipher is not available there (the queue DB is then only sandbox-protected) and
permission/plist behaviour differs — do not use Expo Go for QA of attendance integrity.

### Standalone Android release APK (no dev client, local Gradle)

The app has no `expo-dev-client` dependency, so a release build embeds the JS bundle and runs on its own:

```bash
cd apps/mobile
export EXPO_PUBLIC_API_URL=https://api.your-domain.example   # inlined into the bundle at build time (or put it in .env)
export SAMAY_BUILD_NUMBER=1                                  # → android.versionCode / ios.buildNumber (must increase per upload)
npx expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease
# → android/app/build/outputs/apk/release/app-release.apk
```

- The generated `android/app/build.gradle` signs `release` with the **debug keystore** by default — fine for
  internal sideload testing, NOT for Play. For Play, create an upload keystore and configure
  `signingConfigs.release` (or use `eas build`, which manages credentials).
- `android.package` = `com.digitalsolutionnepal.samay` (placeholder), `versionCode` = `SAMAY_BUILD_NUMBER`
  (default 1), `version` = `SAMAY_APP_VERSION` (default 0.1.0).
- If `EXPO_PUBLIC_API_URL` is `http://…` (e.g. a LAN API for testing), `expo-build-properties` enables
  `usesCleartextTraffic` so the release build can reach it; with an `https://` URL cleartext stays disabled.
- R8 minification / resource shrinking are left off (`expo-build-properties`) until a release has been verified.

### Internal testing

- **Android:** `eas build --profile preview --platform android` produces an APK for direct install; for Play,
  `eas build --profile production --platform android` then `eas submit -p android` to the *Internal testing* track.
- **iOS:** `eas build --profile production --platform ios` then `eas submit -p ios` → TestFlight (internal testers
  need App Store Connect access; external testers need Beta App Review). Location and camera purpose strings are
  reviewed by Apple — keep them accurate (`app.config.ts`).

### Scripts

| Command (in `apps/mobile`) | What |
|---|---|
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | Vitest (pure modules) |
| `pnpm export:android` / `pnpm export:ios` | production JS bundle via `expo export` (proves Metro resolves the monorepo) |
| `pnpm icons` | regenerate PNGs from `assets/brand/*.svg` |

## Privacy and permissions

- **Location is read only at the moment of an attendance action** (check-in/out, break) and, if the employee turns
  it on per alert, for SOS. No background location, no task manager, no `watchPosition`.
- Android manifest (verified with `expo prebuild`): only `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `CAMERA`
  (+ `INTERNET`). `blockedPermissions` strips `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE(_LOCATION)`,
  `RECORD_AUDIO`, `ACTIVITY_RECOGNITION`, `RECEIVE_BOOT_COMPLETED`, `SYSTEM_ALERT_WINDOW`, storage and `VIBRATE`.
  (expo-location's library manifest still declares its foreground-service *components*; without the permissions
  they cannot start, and the app never calls the APIs that use them.)
- iOS Info.plist (verified with `expo prebuild`): `NSLocationWhenInUseUsageDescription` and
  `NSCameraUsageDescription` (EN + NE text) and the temporary-full-accuracy purpose string; no "Always" keys, no
  `UIBackgroundModes`, no microphone, no Face ID.
- Pre-permission explainer uses the shared `location.disclosure` string before the OS prompt.
- Session token: SecureStore (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`), never in SQLite.
- Offline queue + cached "today" screen: SQLite encrypted with SQLCipher, random 256-bit key in SecureStore. The
  cache is cleared on sign-out; unsynced events stay (owned by their user) and sync after that user signs in again.
- Device binding id: SHA-256 of ANDROID_ID / identifierForVendor (fallback: random install id), never the raw id.
  Session device name = model name only (never the user-chosen device name).

## Attendance flow (integrity)

1. Home shows ONE contextual button, driven by the core state machine applied to server events **plus** this
   phone's queued events (so the button is right even offline).
2. Check-in screen: explainer → OS permission (handles denied / blocked / iOS reduced accuracy / Android approximate /
   services off) → `getCurrentPositionAsync({ accuracy: Highest })`, rejecting fixes older than 15 s, retrying up to
   3× while accuracy is worse than the policy's `maxAccuracyM`. Shows ±m and a client-side distance-to-office
   **preview** (core `evaluateGeofence`; the server decides). `isMocked` is sent when the platform reports it.
3. QR (policy `requireQr`, or offered when allowed): `expo-camera` scanner, token validated with core `parseQr`,
   sent as `qrToken` with method `gps_qr` (or `qr` when no usable fix and location is optional).
4. Field staff get visit-reference/note fields (`field_check_in/out`); remote staff use `remote_check_in/out`.
5. `POST /v1/attendance/events` with `clientEventId` (one per attempt — retries reuse it), `deviceId`, `appVersion`,
   `x-device-time`. If NetInfo says offline, or the request fails at the network level, the **same** event is queued.
6. Server error codes map to localized messages + one recovery action (retry location, scan QR, open settings,
   refresh, request correction, sign in) — `src/attendance/errors.ts`.

### Offline queue + sync (`src/offline/*`, unit-tested)

- Each queued event keeps its `clientEventId` and `deviceRecordedAt`; it is shown as **Pending sync**, never verified.
- Flush triggers: connectivity regained, app foregrounded, sign-in, 60 s timer while pending (respecting backoff), "Sync now".
- `POST /v1/attendance/sync` per organization, events in device-recorded order, ≤100 per request.
- Results: accepted / duplicate → synced (server verification status kept — typically *Pending review*);
  rejected → shown with the localized reason and a *Request correction* shortcut; missing result → retried.
- Single-flight flushing, rows marked `sending` before the request and reset on next start
  (`recoverInterrupted`), so a crash between send and ack resends the same id and the server answers `duplicate`.
- Exponential backoff with jitter for network/5xx/429; 401 stops without consuming attempts; a batch-level 400 is
  split into single-event requests.

## Verification performed (in this repository, Linux, no device)

| Command (from `apps/mobile`) | Result |
|---|---|
| `npx tsc --noEmit -p tsconfig.json` | passes |
| `npx vitest run` | 39 tests pass (offline queue + sync manager: 15; API client, error mapping, submit, location policy, timeline projection, calendar grids, formatting, i18n: 24) |
| `EXPO_OFFLINE=1 npx expo install --check` | "Dependencies are up to date" (offline mode validates against the SDK's bundled module list) |
| `npx expo export --platform android` | bundles (Hermes bytecode, ~1570 modules incl. `@samay/core`) |
| `npx expo export --platform ios` | bundles |
| `npx expo prebuild --no-install` (run once before release-build support was added; output deleted) | AndroidManifest / Info.plist inspected as described under *Privacy*. The release-build changes (versionCode, expo-build-properties) were only checked with `expo config`, not prebuild/Gradle |

**Not verified:** running on any emulator or physical device; actual GPS behaviour, camera scanning, SQLCipher
encryption at runtime, SecureStore on specific OEM devices, deep-link opening, Nepali glyph rendering on real
hardware, performance on low-end Android. These need the manual QA below.

## Manual QA checklist (physical devices — at least one low-end Android and one iPhone)

Permissions & location
- [ ] First check-in shows the SAMAY explainer *before* the OS prompt; denying → clear message + *Open settings*.
- [ ] "Don't ask again" / iOS "Never" → blocked state, *Open settings* works, returning and retrying succeeds.
- [ ] iOS *Precise: Off* and Android *Approximate* → "approximate location" message; nothing submitted with a coarse fix.
- [ ] Location services off → message; Android shows the system "turn on location" dialog.
- [ ] Weak GPS (indoors / basement): attempts counter visible, ±m shown, retry works, nothing submitted when accuracy is worse than policy.
- [ ] Mock location app enabled (Android developer options) → warning shown; server marks the event for review.
- [ ] Inside / boundary / outside the office: preview chip matches; server result shown (verified / pending review / outside error with distance).
- [ ] No background location: Android *Settings → Location → App location permissions* shows "Allowed only while in use"; iOS shows "While Using".

QR
- [ ] Policy `requireQr`: scanner opens after the fix; valid code records `gps_qr`; screenshot of an old code → *expired*; second use → *already used*.
- [ ] Camera permission denied → message + settings link.

Offline & clock
- [ ] Airplane mode: check-in → "Saved on this phone", Home shows Pending sync and the button flips to Check out.
- [ ] Re-enable network → badge goes to Syncing → synced; server status shown (usually Pending review).
- [ ] Kill the app while syncing (force-stop) → relaunch → no duplicate record on the server.
- [ ] Offline record older than the policy window / with a stale location → shown as *not accepted* with *Request correction*.
- [ ] Change the phone clock by ±30 min → Home shows the clock-difference warning; times shown are server-corrected.
- [ ] Timezone change on the phone → times still shown in the organization's timezone.

Device classes & rendering
- [ ] Low-end Android (2–3 GB RAM, Android 9–10): cold start time, clock ticking smoothly, check-in under ~10 s with good GPS.
- [ ] Nepali UI: all screens readable, no clipped Devanagari (conjuncts, matras), Devanagari digits in times/dates, BS month names.
- [ ] Large font / display size, dark mode, TalkBack / VoiceOver labels on the main button and tabs.
- [ ] Deep link `adb shell am start -d "samay://join?invite=<token>"` / iOS `xcrun simctl openurl` → invitation preview → accept.

Other
- [ ] Leave: BS date picker month grid matches the official calendar; half-day toggles; cancel pending request.
- [ ] Correction request from a rejected / incomplete day.
- [ ] ID card QR opens the public verify page.
- [ ] SOS: must hold 3 s (short press does nothing); location only requested when the toggle is on; disclaimer + 100/102/101 dial buttons work.
- [ ] Sign out → sign in as a different user on the same phone: previous user's cached screens are gone; their unsynced records are not visible or synced.

## Known API gaps (reported; not changed from this app)

1. **Offline events with a location are rejected as `location_stale` when synced later.** The API measures fix
   age against `deviceSentAt` (sync time) instead of `deviceRecordedAt`, so office/field offline check-ins synced
   more than `maxLocationAgeS` (default 60 s) after capture are rejected (`apps/api/test/attendance.test.ts`
   asserts this). The app shows them as "not accepted" with a correction shortcut.
2. **Breaks are always evaluated as office mode** (`modeOfEvent('break_start') === 'office'`), so a field/remote
   employee's break would be geofence-checked against the branch. The app therefore offers breaks to office staff only.
3. **No location-less mobile method for remote staff** when `remoteRequireLocation` is false — only `web` passes
   without a fix, and it is gated by `webAttendance`. The app sends `gps` with a fix and falls back to `web` only
   when no fix can be taken.
4. **Invitation links are `https://<web>/join?invite=…`**; the app handles `samay://join?invite=…` (and pasted
   links). Universal Links / Android App Links (`apple-app-site-association`, `assetlinks.json`, `associatedDomains`)
   or a web redirect to `samay://` are still needed.
5. **No upload endpoint** for `documentKey` (leave) / `evidenceKey` (corrections); the app tells the user to
   upload documents on the website.
6. `/attendance/me/today` does not expose `outsideAction` / `uncertainAction`, so the client cannot say in
   advance whether "outside" will be rejected or sent to review (the app shows a preview and lets the server decide).
7. Push notifications are not wired (no `expo-notifications`; `POST /v1/me/push-tokens` unused).

## Local Android APK build (verified 2026-12-02)
Produces an internal-test APK (debug-signed) without EAS:
```bash
# prerequisites: JDK 17 + JDK 21, Android cmdline-tools at $ANDROID_HOME (Gradle installs SDK/NDK pieces itself)
cd apps/mobile
EXPO_PUBLIC_API_URL=https://api.your-server.example npx expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease -Porg.gradle.java.installations.paths=/usr/lib/jvm/java-17-openjdk-amd64 \
  -PreactNativeArchitectures=arm64-v8a,armeabi-v7a
# → android/app/build/outputs/apk/release/app-release.apk
```
The server address can also be changed inside the app (sign-in screen → Server address), so one test APK works with any SAMAY server. For Play Store releases, sign with your upload key (EAS Build or a keystore in `android/app`).
