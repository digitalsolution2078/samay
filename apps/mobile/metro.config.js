// Metro configuration for the pnpm monorepo.
// expo/metro-config already detects workspaces, but we set the monorepo paths explicitly so the
// behaviour is obvious and stable: watch the workspace root (for @samay/core sources) and resolve
// modules from the app first, then from the root store.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(projectRoot);

config.watchFolders = [...new Set([...(config.watchFolders ?? []), workspaceRoot])];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules'), path.resolve(workspaceRoot, 'node_modules')];
// pnpm installs packages as symlinks into node_modules/.pnpm; Metro must follow them.
config.resolver.unstable_enableSymlinks = true;
// @samay/core ships TypeScript sources with an "exports" map.
config.resolver.unstable_enablePackageExports = true;
// Native-only app: never bundle the web build or server code.
config.resolver.blockList = [/apps[\\/](api|web)[\\/].*/, /dist-(android|ios)[\\/].*/];

module.exports = config;
