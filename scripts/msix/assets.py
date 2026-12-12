"""The Microsoft Store package's images, from the app icon: python scripts/msix/assets.py ICON.png OUT_DIR

Each at the sizes Windows picks from (resources.pri, made by scripts/msix.mjs, indexes them):
- Square44x44Logo: the taskbar, Start and the app list. targetsize-N are N pixels for the taskbar and lists;
  altform-unplated draws them without the accent-colored plate, lightunplated for the light taskbar.
- Square150x150Logo: the Start tile, the icon at two thirds with room around it.
- StoreLogo: the package's logo in the installer and Settings.
"""

import sys
from pathlib import Path

from PIL import Image

SCALES = (100, 125, 150, 200, 400)
TARGETS = (16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 256)


def fit(icon: Image.Image, size: int, fill: float = 1.0) -> Image.Image:
    """The icon in a transparent square of `size`, taking `fill` of its width."""
    inner = max(1, round(size * fill))
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.alpha_composite(icon.resize((inner, inner), Image.LANCZOS), ((size - inner) // 2, (size - inner) // 2))
    return out


def main(src: str, dest: str) -> None:
    icon = Image.open(src).convert('RGBA')
    out = Path(dest)
    out.mkdir(parents=True, exist_ok=True)

    def save(name: str, image: Image.Image) -> None:
        image.save(out / name, optimize=True)

    for scale in SCALES:
        save(f'Square44x44Logo.scale-{scale}.png', fit(icon, round(44 * scale / 100)))
        save(f'Square150x150Logo.scale-{scale}.png', fit(icon, round(150 * scale / 100), 0.66))
        save(f'StoreLogo.scale-{scale}.png', fit(icon, round(50 * scale / 100)))
    for size in TARGETS:
        image = fit(icon, size)
        save(f'Square44x44Logo.targetsize-{size}.png', image)
        save(f'Square44x44Logo.targetsize-{size}_altform-unplated.png', image)
        save(f'Square44x44Logo.targetsize-{size}_altform-lightunplated.png', image)


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
