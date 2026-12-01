import { defineConfig } from 'vitest/config';

// Unit tests cover the PURE modules only (offline queue, sync manager, location helpers, API client,
// error mapping, calendar grids, i18n). Nothing under test imports react-native or Expo native modules.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
