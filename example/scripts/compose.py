#!/usr/bin/env python3
"""Side-by-side screenshot strip with captions (used for QA/bench reports).

    python3 scripts/compose.py OUT.png 'Label A=a.png' 'Label B=b.png' ... [--height 1100]
"""
import sys

from PIL import Image, ImageDraw, ImageFont


def main() -> int:
    argv = sys.argv[1:]
    height = 1100
    if '--height' in argv:
        i = argv.index('--height')
        height = int(argv[i + 1])
        del argv[i : i + 2]
    if len(argv) < 2:
        print(__doc__)
        return 2
    out, items = argv[0], [a.split('=', 1) for a in argv[1:]]
    ims = []
    for label, path in items:
        im = Image.open(path).convert('RGB')
        ims.append((label, im.resize((round(im.width * height / im.height), height))))
    try:
        font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 30)
    except OSError:
        font = ImageFont.load_default()
    width = sum(im.width for _, im in ims) + 24 * (len(ims) + 1)
    canvas = Image.new('RGB', (width, height + 70), (235, 235, 235))
    draw = ImageDraw.Draw(canvas)
    x = 24
    for label, im in ims:
        draw.text((x, 18), label, fill=(20, 20, 20), font=font)
        canvas.paste(im, (x, 60))
        x += im.width + 24
    canvas.save(out, optimize=True)
    print(out)
    return 0


if __name__ == '__main__':
    sys.exit(main())
