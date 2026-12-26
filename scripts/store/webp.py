"""The README's pictures as WebP, which keeps their clear corners.

Run by compose.mjs: python scripts/store/webp.py <folder> <png> ...
"""
import os
import sys

from PIL import Image

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
for path in sys.argv[2:]:
    to = os.path.join(out, os.path.splitext(os.path.basename(path))[0] + '.webp')
    image = Image.open(path)
    image.save(to, 'WEBP', quality=86, method=6)
    print(f'  {os.path.relpath(to)}  {image.width}x{image.height}  {os.path.getsize(to) // 1024} KB')
