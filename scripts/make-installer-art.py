"""Installer art for electron-builder, generated from the app icon (needs Pillow).

    python scripts/make-installer-art.py

Writes into apps/desktop/build-resources:
  icon.ico                 Windows installer/uninstaller icon (16-256 px)
  installerSidebar.bmp     NSIS welcome/finish page art (164x314)
  uninstallerSidebar.bmp   same art for the uninstaller
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent / 'apps' / 'desktop'
OUT = ROOT / 'build-resources'
BG, SURFACE, TEXT, MUTED, ACCENT = (10, 10, 11), (20, 20, 22), (237, 237, 237), (138, 138, 143), (0, 229, 255)


def font(size: int, bold: bool = False):
    for name in (['segoeuib.ttf', 'arialbd.ttf', 'DejaVuSans-Bold.ttf'] if bold else ['segoeui.ttf', 'arial.ttf', 'DejaVuSans.ttf']):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def sidebar(path: Path, line: str) -> None:
    w, h, s = 164, 314, 4  # draw at 4x, then downsample for smooth edges
    img = Image.new('RGB', (w * s, h * s), BG)
    d = ImageDraw.Draw(img)
    # Soft glow behind the ring.
    cx, cy, r = w * s // 2, 112 * s, 34 * s
    for i in range(24, 0, -1):
        a = int(18 * (1 - i / 24) ** 2)
        d.ellipse((cx - r - i * s * 2, cy - r - i * s * 2, cx + r + i * s * 2, cy + r + i * s * 2), fill=tuple(int(BG[k] + (ACCENT[k] - BG[k]) * a / 255) for k in range(3)))
    # The "0" ring.
    d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=ACCENT, width=7 * s)
    # Wordmark: zer + 0 (accent) + bot.
    f = font(22 * s, bold=True)
    parts = [('zer', TEXT), ('0', ACCENT), ('bot', TEXT)]
    widths = [d.textlength(t, font=f) for t, _ in parts]
    x = cx - sum(widths) / 2
    for (t, color), tw in zip(parts, widths):
        d.text((x, 172 * s), t, font=f, fill=color)
        x += tw
    small = font(9 * s)
    for i, text in enumerate(line.split('\n')):
        d.text((cx, 210 * s + i * 14 * s), text, font=small, fill=MUTED, anchor='mt')
    d.rectangle((0, (h - 3) * s, w * s, h * s), fill=SURFACE)
    img.resize((w, h), Image.LANCZOS).save(path, format='BMP')


def main() -> None:
    OUT.mkdir(exist_ok=True)
    icon = Image.open(ROOT / 'resources' / 'icon.png').convert('RGBA')
    icon.save(OUT / 'icon.ico', sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    sidebar(OUT / 'installerSidebar.bmp', 'zero lock-in.\nevery model. one chat.')
    sidebar(OUT / 'uninstallerSidebar.bmp', 'Your chats stay in your\ndata folder unless you\ndelete it.')
    print('wrote', ', '.join(p.name for p in sorted(OUT.glob('*')) if p.suffix in ('.ico', '.bmp')))


if __name__ == '__main__':
    main()
