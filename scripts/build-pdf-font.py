"""Dev-time: merge the Latin and Arabic subsets of IBM Plex Sans Arabic (SIL OFL)
into one TrueType font per weight, for client-side PDF reports (jsPDF needs a
single TTF that has both scripts and the Arabic presentation forms).

    pip install fonttools && python3 scripts/build-pdf-font.py
"""
import os
from fontTools.merge import Merger
from fontTools.ttLib import TTFont

SRC = 'node_modules/@fontsource/ibm-plex-sans-arabic/files/'
OUT = 'src/assets/fonts/'
os.makedirs(OUT, exist_ok=True)
for weight in ('400', '700'):
    parts = []
    for subset in ('latin', 'arabic'):
        f = TTFont(f'{SRC}ibm-plex-sans-arabic-{subset}-{weight}-normal.woff')
        f.flavor = None  # woff -> plain sfnt
        path = f'/tmp/plex-{subset}-{weight}.ttf'
        f.save(path)
        parts.append(path)
    merged = Merger().merge(parts)
    target = f'{OUT}plex-arabic-{weight}.ttf'
    merged.save(target)
    cmap = TTFont(target).getBestCmap()
    print(target, os.path.getsize(target), 'bytes;', len(cmap), 'chars;', 'A' if 0x41 in cmap else '-', 'ا' if 0x627 in cmap else '-', 'presentation forms:', sum(1 for c in cmap if 0xFE70 <= c <= 0xFEFF))
