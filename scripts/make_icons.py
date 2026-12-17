"""Regenerate the extension icons and the OAuth consent-screen logo. Usage: python3 scripts/make_icons.py"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BLUE = (26, 115, 232)


def draw(size, rounded=True):
    S = size * 4  # supersample, then downscale for smooth edges
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if rounded:
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=S // 5, fill=BLUE)
    else:
        d.rectangle([0, 0, S - 1, S - 1], fill=BLUE)
    d.rounded_rectangle([S * .16, S * .32, S * .62, S * .68], radius=S // 16, fill="white")  # camera body
    d.polygon([(S * .64, S * .5), (S * .84, S * .34), (S * .84, S * .66)], fill="white")  # lens
    d.line([(S * .14, S * .2), (S * .86, S * .8)], fill=BLUE, width=int(S * .12))  # "off" slash
    d.line([(S * .14, S * .2), (S * .86, S * .8)], fill="white", width=int(S * .05))
    return im.resize((size, size), Image.LANCZOS)


for s in (16, 32, 48, 128):
    draw(s).save(ROOT / "icons" / f"{s}.png")
# Google OAuth consent screen: 120x120, square, opaque (Google applies its own rounding).
draw(120, rounded=False).convert("RGB").save(ROOT / "store" / "oauth-logo-120.png")
# Chrome Web Store listing icon: 128x128 with 96x96 artwork and 16px transparent padding.
store_icon = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
store_icon.paste(draw(96), (16, 16), draw(96))
store_icon.save(ROOT / "store" / "store-icon-128.png")
draw(512).save(ROOT / "store" / "icon-512.png")
print("icons written")
