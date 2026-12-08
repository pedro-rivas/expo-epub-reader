// Learn more https://docs.expo.dev/guides/customizing-metro
/* global __dirname */
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const packageRoot = path.resolve(projectRoot, '..');

const config = getDefaultConfig(projectRoot);

// Let Metro read the package source in the parent folder.
config.watchFolders = [packageRoot];

// Resolve `expo-epub-reader` to the package source (its "react-native" field points at src/).
config.resolver.extraNodeModules = {
  'expo-epub-reader': packageRoot,
};

// The package has its own node_modules for development (tests, types). Make sure the
// example only ever uses ONE copy of these runtime packages – the example's.
const singletons = [
  'react',
  'react-native',
  'react-native-skia',
  'expo',
  'expo-file-system',
  'expo-modules-core',
  'react-native-reanimated',
  'react-native-worklets',
  'react-native-gesture-handler',
];
const escape = (s) => s.replace(/[/\\^$.*+?()[\]{}|]/g, '\\$&');
config.resolver.blockList = [
  ...[].concat(config.resolver.blockList ?? []),
  ...singletons.map((name) => new RegExp(`^${escape(path.join(packageRoot, 'node_modules', name))}\\/.*$`)),
];
config.resolver.nodeModulesPaths = [path.join(projectRoot, 'node_modules'), path.join(packageRoot, 'node_modules')];
for (const name of singletons) {
  config.resolver.extraNodeModules[name] = path.join(projectRoot, 'node_modules', name);
}

// Bundle .epub files as assets
config.resolver.assetExts.push('epub');

// worklets bundle mode (see babel.config.js)
if (process.env.EPUB_WORKLETS_BUNDLE_MODE === '1') {
  require('react-native-worklets/bundleMode').getBundleModeMetroConfig(config);
}

module.exports = config;
