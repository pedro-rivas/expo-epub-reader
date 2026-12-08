/**
 * Page curl: a page turned like paper, its lifted corner following the finger. The shader
 * draws the page being turned (`from`) rolled over a cylinder whose axis is the fold, its
 * back showing the page's paper with a trace of the print showing through, over the page
 * it uncovers (`to`), with soft shadows.
 *
 * Geometry, in a frame where the page's spine is on the left (right-to-left books are
 * mirrored): the corner `corner` of the page has been pulled to `finger`. The fold runs
 * across the direction `dir` from the finger to the corner; the paper beyond it wraps
 * around a cylinder of radius R lying on the page, and what is left after half a turn lies
 * flat, upside down, on top. The corner (at distance a from the fold, along the paper)
 * comes to rest at the finger: a - πR = |corner - finger| - a, so a = (|corner - finger| + πR) / 2.
 */
import { FilterMode, Skia, TileMode, type SkImage, type SkPath, type SkPicture, type SkRuntimeEffect, type SkShader } from 'react-native-skia';

export const PAGE_CURL_SKSL = `
uniform shader fromPage;
uniform shader toPage;
uniform float2 size;
uniform float2 corner;
uniform float2 finger;
uniform float maxRadius;
uniform float flip;
uniform float4 paper;

const float PI = 3.14159265;

// the frame with the spine on the left <-> the view (a mirror is its own inverse)
float2 view(float2 q) {
  return flip > 0.5 ? float2(size.x - q.x, q.y) : q;
}

bool onPage(float2 q) {
  return q.x >= 0.0 && q.y >= 0.0 && q.x <= size.x && q.y <= size.y;
}

// how far a point lies outside the page (0 inside)
float outside(float2 q) {
  return length(max(max(-q, q - size), float2(0.0)));
}

// the back of the page: its paper, with a trace of the print showing through (dark paper
// a little lighter, so the page turned over stands out from the one under it)
half4 backOf(float2 q, float light) {
  half4 c = fromPage.eval(view(q));
  float lift = 0.1 * (1.0 - dot(paper.rgb, float3(0.299, 0.587, 0.114)));
  return half4((mix(paper.rgb, c.rgb, 0.12) + lift) * light, 1.0);
}

half4 main(float2 xy) {
  float2 p = view(xy);
  float2 v = corner - finger;
  float len = length(v);
  if (len < 0.5) return fromPage.eval(xy);
  float2 dir = v / len;
  // flat at rest, rounder as the page lifts
  float r = min(maxRadius, len / 4.0);
  float a = (len + PI * r) / 2.0;
  float2 fold = corner - dir * a;
  float d = dot(p - fold, dir);
  float2 foot = p - dir * d;

  if (d < 0.0) {
    // the flat part of the page, under the part turned over
    float2 s = foot + dir * (PI * r - d);
    if (onPage(s)) return backOf(s, 0.94);
    half4 c = fromPage.eval(xy);
    float shade = 0.2 * (1.0 - smoothstep(0.0, r + 1.0, outside(s)));
    return half4(c.rgb * (1.0 - shade), c.a);
  }
  if (d < r) {
    // the roll: its upper half (the back of the page) over its lower half (the front)
    float t = asin(d / r);
    float light = 0.7 + 0.3 * cos(t);
    float2 top = foot + dir * (r * (PI - t));
    if (onPage(top)) return backOf(top, light);
    float2 bottom = foot + dir * (r * t);
    if (onPage(bottom)) {
      half4 c = fromPage.eval(view(bottom));
      return half4(c.rgb * light, c.a);
    }
  }
  // the page uncovered, in the roll's shadow
  half4 c = toPage.eval(xy);
  float shade = 0.3 * (1.0 - smoothstep(0.0, 1.5 * r + 1.0, d - r));
  return half4(c.rgb * (1.0 - shade), c.a);
}
`;

let effect: SkRuntimeEffect | null | undefined;

/** The compiled curl shader (null if Skia can't compile it). */
export function pageCurlEffect(): SkRuntimeEffect | null {
  if (effect === undefined) effect = Skia.RuntimeEffect.Make(PAGE_CURL_SKSL);
  return effect;
}

/** Where the curl is: the page's size, the corner lifted, the finger, the roll's radius. */
export interface CurlState {
  width: number;
  height: number;
  cornerX: number;
  cornerY: number;
  fingerX: number;
  fingerY: number;
  /** Radius of the roll once the page is well lifted. */
  radius: number;
  /** The spine is on the right (right-to-left books): everything is mirrored. */
  rtl: boolean;
  /** The paper's colour as [r, g, b, a] in 0…1 (the back of the page). */
  paper: ArrayLike<number>;
}

/** The shader's uniforms, in declaration order. */
export function curlUniforms(s: CurlState): number[] {
  'worklet';
  return [s.width, s.height, s.cornerX, s.cornerY, s.fingerX, s.fingerY, s.radius, s.rtl ? 1 : 0, s.paper[0], s.paper[1], s.paper[2], s.paper[3]];
}

/** The radius of the roll for a page of this width. */
export function curlRadius(width: number): number {
  'worklet';
  return Math.max(12, Math.min(48, width * 0.07));
}

/**
 * Where the finger is when the page has gone (turned out of view to the left, shadow and
 * all), for a page of this width.
 */
export function curlGone(width: number): number {
  'worklet';
  return -(width + 3 * curlRadius(width));
}

/** Records `from` curling over `to` as a picture (`from` and `to` are page shaders). */
export function recordCurl(fx: SkRuntimeEffect, from: SkShader, to: SkShader, s: CurlState): SkPicture {
  'worklet';
  const recorder = Skia.PictureRecorder();
  const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, s.width, s.height));
  const paint = Skia.Paint();
  paint.setShader(fx.makeShaderWithChildren(curlUniforms(s), [from, to]));
  canvas.drawPaint(paint);
  return recorder.finishRecordingAsPicture();
}

/** What a page shows: its paper, highlights under the text, then the text (a picture or image). */
export interface PageContent {
  width: number;
  height: number;
  background: string;
  marks?: readonly { path: SkPath; color: string }[];
  picture?: SkPicture;
  image?: SkImage;
}

/** A page as a shader for the curl (built on the JS thread, used on the UI thread). */
export function pageShader(page: PageContent): SkShader {
  const recorder = Skia.PictureRecorder();
  const bounds = Skia.XYWHRect(0, 0, page.width, page.height);
  const canvas = recorder.beginRecording(bounds);
  canvas.drawColor(Skia.Color(page.background));
  for (const m of page.marks ?? []) {
    const paint = Skia.Paint();
    paint.setColor(Skia.Color(m.color));
    canvas.drawPath(m.path, paint);
  }
  if (page.picture) canvas.drawPicture(page.picture);
  if (page.image) canvas.drawImageRect(page.image, Skia.XYWHRect(0, 0, page.image.width(), page.image.height()), bounds, Skia.Paint());
  return recorder.finishRecordingAsPicture().makeShader(TileMode.Decal, TileMode.Decal, FilterMode.Linear, undefined, bounds);
}
