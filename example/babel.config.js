// Default: babel-preset-expo (adds the worklets plugin automatically).
// EPUB_WORKLETS_BUNDLE_MODE=1: worklets "bundle mode", so modules (the EPUB parser) can
// run inside worklet runtimes — used by the `parseThread: 'worklet'` experiment.
module.exports = function (api) {
  const bundleMode = process.env.EPUB_WORKLETS_BUNDLE_MODE === '1';
  api.cache.using(() => `${bundleMode}-v2`);
  return bundleMode
    ? {
        presets: [['babel-preset-expo', { worklets: false, reanimated: false }]],
        plugins: [
          [
            'react-native-worklets/plugin',
            // let worklets in the library's src import its modules on worklet runtimes
            { bundleMode: true, importForwarding: { relativePaths: ['expo-epub-reader/src'] } },
          ],
        ],
      }
    : { presets: ['babel-preset-expo'] };
};
