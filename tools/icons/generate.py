# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow>=11.0"]
# ///
"""Render app and addon icons (coral tile with a stylised record)."""

from pathlib import Path

from PIL import Image, ImageDraw

ACCENT = (255, 107, 90)
DARK = (15, 15, 18)
WHITE = (242, 242, 245)

TARGETS = {
    "public/icons/icon-192.png": 192,
    "public/icons/icon-512.png": 512,
    "public/icons/apple-touch-icon.png": 180,
    "addon/icon.png": 256,
}


def render(size: int) -> Image.Image:
    scale = 4
    s = size * scale
    image = Image.new("RGB", (s, s), ACCENT)
    draw = ImageDraw.Draw(image)
    c = s / 2
    r = s * 0.34
    draw.ellipse((c - r, c - r, c + r, c + r), fill=DARK)
    for ring in (0.27, 0.21):
        rr = s * ring
        draw.ellipse((c - rr, c - rr, c + rr, c + rr), outline=(40, 40, 48), width=max(1, s // 120))
    label = s * 0.11
    draw.ellipse((c - label, c - label, c + label, c + label), fill=ACCENT)
    hole = s * 0.02
    draw.ellipse((c - hole, c - hole, c + hole, c + hole), fill=WHITE)
    return image.resize((size, size), Image.LANCZOS)


def main() -> None:
    for path, size in TARGETS.items():
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        render(size).save(path, "PNG", optimize=True)
        print(f"wrote {path} ({size}px)")


if __name__ == "__main__":
    main()
