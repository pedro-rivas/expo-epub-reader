#!/usr/bin/env python3
"""Compare two screenshot folders from scripts/shots.mjs.

    python3 scripts/pixeldiff.py <baseline-dir> <candidate-dir> [--threshold 0.05]

A pixel counts as different when any channel differs by more than 24 (anti-aliasing
noise stays below that). Prints the share of differing pixels per shot and exits 1 when
any shot exceeds --threshold percent. Writes <candidate-dir>/diff-<name>.png highlighting
differences for shots that differ at all.
"""
import os
import sys

from PIL import Image, ImageChops


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    threshold = 0.05
    if '--threshold' in sys.argv:
        threshold = float(sys.argv[sys.argv.index('--threshold') + 1])
    if len(args) != 2:
        print(__doc__)
        return 2
    base, cand = args
    names = sorted(n for n in os.listdir(base) if n.endswith('.png') and not n.startswith('diff-'))
    worst = 0.0
    missing = 0
    for name in names:
        other = os.path.join(cand, name)
        if not os.path.exists(other):
            print(f'{name:28s} MISSING in candidate')
            missing += 1
            continue
        a = Image.open(os.path.join(base, name)).convert('RGB')
        b = Image.open(other).convert('RGB')
        if a.size != b.size:
            print(f'{name:28s} SIZE {a.size} vs {b.size}')
            worst = 100.0
            continue
        diff = ImageChops.difference(a, b).convert('L').point(lambda v: 255 if v > 24 else 0)
        changed = diff.histogram()[255]
        pct = 100.0 * changed / (a.size[0] * a.size[1])
        worst = max(worst, pct)
        mark = 'OK ' if pct <= threshold else 'DIFF'
        print(f'{name:28s} {mark} {pct:7.3f}% pixels differ')
        if changed:
            Image.composite(Image.new('RGB', a.size, (255, 0, 0)), b, diff).save(os.path.join(cand, f'diff-{name}'))
    print(f'worst {worst:.3f}% · threshold {threshold}% · {len(names)} shots · {missing} missing')
    return 1 if worst > threshold or missing else 0


if __name__ == '__main__':
    sys.exit(main())
