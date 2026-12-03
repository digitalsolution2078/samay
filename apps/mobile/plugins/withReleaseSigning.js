/**
 * Expo config plugin: sign Android release builds with the Play upload key when it is provided.
 * Credentials come from environment variables at build time (never committed):
 *   SAMAY_UPLOAD_STORE_FILE, SAMAY_UPLOAD_STORE_PASSWORD, SAMAY_UPLOAD_KEY_ALIAS, SAMAY_UPLOAD_KEY_PASSWORD
 * Without them, release builds keep using the debug key (internal testing only).
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// samay-release-signing';

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let g = cfg.modResults.contents;
    if (g.includes(MARK)) return cfg;
    g = g.replace(
      /signingConfigs \{\n(\s+)debug \{/,
      (m, indent) =>
        `signingConfigs { ${MARK}\n${indent}if (System.getenv('SAMAY_UPLOAD_STORE_FILE')) {\n${indent}    release {\n${indent}        storeFile file(System.getenv('SAMAY_UPLOAD_STORE_FILE'))\n${indent}        storePassword System.getenv('SAMAY_UPLOAD_STORE_PASSWORD')\n${indent}        keyAlias System.getenv('SAMAY_UPLOAD_KEY_ALIAS')\n${indent}        keyPassword System.getenv('SAMAY_UPLOAD_KEY_PASSWORD')\n${indent}    }\n${indent}}\n${indent}debug {`,
    );
    g = g.replace(
      /(release \{\n\s+\/\/ Caution![^\n]*\n\s+\/\/ see[^\n]*\n\s+)signingConfig signingConfigs\.debug/,
      `$1signingConfig System.getenv('SAMAY_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug`,
    );
    cfg.modResults.contents = g;
    return cfg;
  });
};
