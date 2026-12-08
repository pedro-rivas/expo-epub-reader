/**
 * The page curl shader with real Skia (CanvasKit), read back pixel by pixel: a red page
 * curling off a blue one.
 *
 * @jest-environment ./internal/jest/skia-env.js
 */

jest.mock('react-native', () => ({
  PixelRatio: { get: () => 1 },
  Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.default },
}));
require('react-native-skia/jestSetup.js');

const { curlGone, pageCurlEffect, pageShader, recordCurl } = require('../pageCurl') as typeof import('../pageCurl');

const W = 100;
const H = 100;
const RED = pageShader({ width: W, height: H, background: '#ff0000' });
const BLUE = pageShader({ width: W, height: H, background: '#0000ff' });
const WHITE = [1, 1, 1, 1];

/** Draws the curl and returns a function reading the pixel at (x, y) as [r, g, b]. */
function curl(fingerX: number, fingerY: number, opts: { rtl?: boolean; cornerY?: number; radius?: number; paper?: number[] } = {}) {
  const picture = recordCurl(pageCurlEffect()!, RED, BLUE, {
    width: W,
    height: H,
    cornerX: W,
    cornerY: opts.cornerY ?? H,
    fingerX,
    fingerY,
    radius: opts.radius ?? 7,
    rtl: !!opts.rtl,
    paper: opts.paper ?? WHITE,
  });
  const ck = (globalThis as unknown as { CanvasKit: any }).CanvasKit;
  const surface = ck.MakeSurface(W, H);
  surface.getCanvas().drawPicture((picture as unknown as { ref: unknown }).ref);
  surface.flush();
  const image = surface.makeImageSnapshot();
  const pixels: Uint8Array = image.readPixels(0, 0, {
    width: W,
    height: H,
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB,
  });
  surface.delete();
  return (x: number, y: number) => Array.from(pixels.slice((y * W + x) * 4, (y * W + x) * 4 + 3));
}

describe('page curl', () => {
  it('compiles', () => {
    expect(pageCurlEffect()).not.toBeNull();
  });

  it('shows the page flat while the corner is where it belongs', () => {
    const at = curl(W, H);
    for (const [x, y] of [[0, 0], [50, 50], [99, 99]]) expect(at(x, y)).toEqual([255, 0, 0]);
  });

  it('shows only the next page once the page has gone', () => {
    const at = curl(curlGone(W), H);
    for (const [x, y] of [[0, 0], [50, 50], [99, 99]]) expect(at(x, y)).toEqual([0, 0, 255]);
  });

  it('half turned: the page on the left, its pale back folded over it, the next page on the right', () => {
    // pulled straight from the right edge to x = 40: the fold is at x = 59, the roll 7 wide
    const at = curl(40, H);
    expect(at(10, 50)).toEqual([255, 0, 0]); // still flat, not covered
    const back = at(50, 50); // turned over: paper, a trace of red
    expect(back[0]).toBeGreaterThan(200);
    expect(back[1]).toBeGreaterThan(180);
    expect(back[1]).toBeLessThan(back[0]);
    const next = at(95, 50); // uncovered
    expect(next[2]).toBeGreaterThan(200);
    expect(next[0]).toBe(0);
  });

  it('on dark paper, the back of the page is a little lighter than the paper', () => {
    const at = curl(40, H, { paper: [0, 0, 0, 1] });
    const back = at(50, 50);
    expect(back[1]).toBeGreaterThan(15); // not black: lifted
    expect(back[0]).toBeGreaterThan(back[1]); // with a trace of the red print
  });

  it('pulling a corner folds the page on a slant', () => {
    // the bottom-right corner pulled up and left: the fold runs diagonally, so the top
    // right is still page while the bottom right is uncovered
    const at = curl(45, 55);
    expect(at(95, 2)[0]).toBe(255);
    expect(at(95, 97)[2]).toBeGreaterThan(200);
  });

  it('mirrors for right-to-left books: the spine on the right, the page lifting on the left', () => {
    const at = curl(40, H, { rtl: true });
    expect(at(89, 50)).toEqual([255, 0, 0]);
    expect(at(4, 50)[2]).toBeGreaterThan(200);
  });
});
