import type { ExpoConfig, ConfigContext } from 'expo/config';

/**
 * SAMAY — A Hajiri App (समय — हाजिरी एप) — employee mobile app.
 *
 * PLACEHOLDERS TO CONFIRM BEFORE STORE SUBMISSION (see README.md):
 *   - Android applicationId / iOS bundleIdentifier `com.digitalsolutionnepal.samay`
 *   - EAS project id (`extra.eas.projectId`) — set via `eas init`
 *   - Brand colours (provisional, from packages/core/src/design/tokens.ts)
 */
const BRAND_PRIMARY = '#5B2CA0'; // official brand.500

/**
 * Release identity. Bump APP_VERSION for user-visible releases; BUILD_NUMBER must increase for EVERY build uploaded
 * to Play / TestFlight (Android versionCode, iOS buildNumber). Both can be overridden from CI via env.
 */
const APP_VERSION = process.env.SAMAY_APP_VERSION ?? '0.1.0';
const BUILD_NUMBER = Number(process.env.SAMAY_BUILD_NUMBER ?? 1);

/**
 * The API URL is inlined into the JS bundle at build time (EXPO_PUBLIC_API_URL), including for a Gradle
 * `assembleRelease` — export it before building. Plain-HTTP APIs (e.g. a LAN dev server) are blocked by Android 9+
 * in release builds unless cleartext traffic is allowed, so it is enabled ONLY when the configured URL is http://.
 */
const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';
const ALLOW_CLEARTEXT = API_URL.startsWith('http://');
const DARK_BACKGROUND = '#0B0D10'; // neutral.950

const LOCATION_WHEN_IN_USE =
  'SAMAY uses your location only at the moment you check in or check out, to confirm you are at your workplace. ' +
  'It never tracks you in the background. समयले तपाईंको स्थान हाजिरी गर्दा मात्र प्रयोग गर्छ।';
const CAMERA_USAGE =
  'SAMAY uses the camera only to scan your office attendance QR code. No photos are taken or stored. ' +
  'समयले क्यामेरा कार्यालयको QR कोड स्क्यान गर्न मात्र प्रयोग गर्छ।';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'SAMAY',
  slug: 'samay',
  scheme: 'samay',
  version: APP_VERSION,
  orientation: 'portrait',
  icon: './assets/brand/icon.png',
  userInterfaceStyle: 'automatic',
  description: 'SAMAY — A Hajiri App. Attendance for teams in Nepal. A product by Digital Solution Pvt. Ltd.',
  ios: {
    bundleIdentifier: 'com.digitalsolutionnepal.samay', // PLACEHOLDER — confirm
    buildNumber: String(BUILD_NUMBER),
    supportsTablet: false,
    infoPlist: {
      NSLocationWhenInUseUsageDescription: LOCATION_WHEN_IN_USE,
      NSCameraUsageDescription: CAMERA_USAGE,
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: 'com.digitalsolutionnepal.samay', // PLACEHOLDER — confirm
    versionCode: BUILD_NUMBER,
    adaptiveIcon: {
      foregroundImage: './assets/brand/adaptive-icon.png',
      monochromeImage: './assets/brand/adaptive-icon-monochrome.png',
      backgroundColor: BRAND_PRIMARY,
    },
    // Foreground location + camera ONLY.
    permissions: ['android.permission.ACCESS_FINE_LOCATION', 'android.permission.ACCESS_COARSE_LOCATION', 'android.permission.CAMERA'],
    // Explicitly strip anything a library might merge in: no background location, no foreground-service tracking,
    // no microphone (expo-camera adds RECORD_AUDIO by default), no boot receivers.
    blockedPermissions: [
      'android.permission.ACCESS_BACKGROUND_LOCATION',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_LOCATION',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.RECORD_AUDIO',
      'android.permission.ACTIVITY_RECOGNITION',
      'com.google.android.gms.permission.ACTIVITY_RECOGNITION',
      'android.permission.SYSTEM_ALERT_WINDOW',
      // Added by the default native template; SAMAY does not need them.
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.VIBRATE',
    ],
    intentFilters: [
      {
        action: 'VIEW',
        category: ['BROWSABLE', 'DEFAULT'],
        data: [{ scheme: 'samay', host: 'join' }],
      },
    ],
  },
  web: { favicon: './assets/brand/favicon.png' },
  plugins: [
    './plugins/withReleaseSigning',
    'expo-router',
    [
      'expo-splash-screen',
      {
        image: './assets/brand/splash-icon.png',
        imageWidth: 160,
        resizeMode: 'contain',
        backgroundColor: '#FFFFFF',
        dark: { image: './assets/brand/splash-icon.png', backgroundColor: DARK_BACKGROUND },
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission: LOCATION_WHEN_IN_USE,
        // Never ask for "Always": remove those Info.plist keys entirely.
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
        locationFullAccuracyPermission: 'SAMAY needs your precise location to confirm you are inside your office area when you check in or out.',
        // Foreground only: never request "Always", never run a location foreground service.
        isIosBackgroundLocationEnabled: false,
        isAndroidBackgroundLocationEnabled: false,
        isAndroidForegroundServiceEnabled: false,
        isAndroidMotionActivityEnabled: false,
        motionUsagePermission: false,
      },
    ],
    [
      'expo-camera',
      {
        cameraPermission: CAMERA_USAGE,
        microphonePermission: false,
        recordAudioAndroid: false,
        barcodeScannerEnabled: true,
      },
    ],
    // SQLCipher: the offline attendance queue is encrypted at rest with a per-install key kept in SecureStore.
    ['expo-sqlite', { useSQLCipher: true }],
    // Session token is stored without biometric prompts, so no Face ID usage string is declared.
    ['expo-secure-store', { faceIDPermission: false }],
    'expo-localization',
    // Standalone release builds (no dev client): the JS bundle is embedded in the APK by Gradle `assembleRelease`.
    [
      'expo-build-properties',
      {
        android: {
          usesCleartextTraffic: ALLOW_CLEARTEXT,
          enableMinifyInReleaseBuilds: false,
          enableShrinkResourcesInReleaseBuilds: false,
        },
      },
    ],
  ],
  experiments: { typedRoutes: false },
  extra: {
    apiUrl: API_URL,
    brandIsProvisional: true,
  },
});
