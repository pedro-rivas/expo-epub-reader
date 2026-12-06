/* eslint-disable import/no-default-export */
/**
 * Jest environment for tests that use real Skia (CanvasKit). CanvasKit is created in the
 * environment's realm while test code runs in jest's VM context, so CanvasKit's
 * `x instanceof Array` checks (e.g. for text shadows) reject arrays made by the tests.
 * On devices there is a single realm; here we make `instanceof Array` realm-agnostic.
 */
import SkiaEnvironment from 'react-native-skia/jestEnv.js';

export default class SkiaTestEnvironment extends SkiaEnvironment {
  async setup() {
    await super.setup();
    Object.defineProperty(Array, Symbol.hasInstance, { value: (v) => Array.isArray(v), configurable: true });
  }
}
