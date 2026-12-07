#!/usr/bin/env python3
"""
Builds the web font fixtures for src/core/__tests__/woff.test.ts: a tiny synthetic font
(our own outlines, nothing licensed) saved as TrueType, WOFF and WOFF2.

  .notdef  a box
  space    no outline
  A        two contours, off-curve points, short and long deltas, negative coordinates,
           and the "overlap simple" flag
  B        a curve with TrueType instructions
  C        a composite: A, and B scaled and moved (word arguments)

  test.ttf            the font
  test.woff           WOFF 1 (zlib)
  test.woff2          WOFF 2, glyf/loca transformed
  test-hmtx.woff2     WOFF 2, glyf/loca and hmtx transformed

Needs fontTools and brotli (pip install fonttools brotli).
Run from the repo root: python3 internal/fonts/make-test-fonts.py
"""
import os

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import ttProgram
from fontTools.ttLib.tables._g_l_y_f import GlyphComponent, flagOverlapSimple
from fontTools.ttLib.woff2 import compress

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'core', '__fixtures__', 'fonts')


def box(pen, x0, y0, x1, y1):
    pen.moveTo((x0, y0))
    pen.lineTo((x0, y1))
    pen.lineTo((x1, y1))
    pen.lineTo((x1, y0))
    pen.closePath()


def build():
    fb = FontBuilder(1000, isTTF=True)
    order = ['.notdef', 'space', 'A', 'B', 'C']
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap({0x20: 'space', 0x41: 'A', 0x42: 'B', 0x43: 'C'})

    glyphs = {}
    pen = TTGlyphPen(None)
    box(pen, 50, 0, 450, 700)
    glyphs['.notdef'] = pen.glyph()

    glyphs['space'] = TTGlyphPen(None).glyph()

    pen = TTGlyphPen(None)
    pen.moveTo((-20, 0))
    pen.lineTo((300, 700))
    pen.qCurveTo((340, 760), (380, 700))  # off-curve point
    pen.lineTo((700, 0))
    pen.lineTo((560, -5))
    pen.lineTo((330, 520))  # long and short deltas
    pen.closePath()
    pen.moveTo((250, 200))
    pen.lineTo((450, 200))
    pen.lineTo((350, 330))
    pen.closePath()
    a = pen.glyph()
    a.flags[0] |= flagOverlapSimple
    glyphs['A'] = a

    pen = TTGlyphPen(None)
    pen.moveTo((80, 0))
    pen.lineTo((80, 700))
    pen.qCurveTo((600, 690), (590, 360), (330, 350))
    pen.qCurveTo((640, 330), (620, 10), (80, 0))
    pen.closePath()
    b = pen.glyph()
    b.program = ttProgram.Program()
    b.program.fromBytecode(bytes([0xB0, 0x01, 0x2B, 0xB1, 0x02, 0x03]))  # PUSHB/SRP and friends
    glyphs['B'] = b

    pen = TTGlyphPen(None)
    c = pen.glyph()
    c.numberOfContours = -1
    first = GlyphComponent()
    first.glyphName = 'A'
    first.x, first.y = 0, 0
    first.flags = 0x0004  # ROUND_XY_TO_GRID
    second = GlyphComponent()
    second.glyphName = 'B'
    second.x, second.y = 700, -300  # word arguments
    second.flags = 0x0004
    second.transform = [[0.5, 0], [0, 0.5]]  # WE_HAVE_A_SCALE
    c.components = [first, second]
    glyphs['C'] = c

    fb.setupGlyf(glyphs)
    metrics = {'.notdef': (500, 50), 'space': (250, 0), 'A': (720, -20), 'B': (680, 80), 'C': (1100, -20)}
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    fb.setupNameTable({'familyName': 'Woff Test', 'styleName': 'Regular'})
    fb.setupOS2(sTypoAscender=800, usWinAscent=800, usWinDescent=200)
    fb.setupPost()
    fb.setupMaxp()
    return fb.font


def main():
    os.makedirs(OUT, exist_ok=True)
    ttf = os.path.join(OUT, 'test.ttf')
    font = build()
    font.save(ttf)
    woff = TTFont(ttf)
    woff.flavor = 'woff'
    woff.save(os.path.join(OUT, 'test.woff'))
    compress(ttf, os.path.join(OUT, 'test.woff2'))
    compress(ttf, os.path.join(OUT, 'test-hmtx.woff2'), transform_tables={'glyf', 'loca', 'hmtx'})
    for name in sorted(os.listdir(OUT)):
        print(name, os.path.getsize(os.path.join(OUT, name)))


if __name__ == '__main__':
    main()
