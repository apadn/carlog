"""生成车库管家应用图标（PWA / iOS / Android / 收藏夹）。

用法：python tools/make_app_icons.py
依赖：Pillow
"""
import pathlib

from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "static" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

TOP = (26, 28, 34)
BOTTOM = (0, 113, 227)
WHITE = (255, 255, 255, 255)
GLASS = (16, 22, 34, 235)
TIRE = (16, 18, 22, 255)
S = 4  # supersample


def gradient(size: int) -> Image.Image:
    col = Image.new("RGB", (1, size))
    for y in range(size):
        t = y / max(size - 1, 1)
        col.putpixel((0, y), tuple(int(TOP[i] + (BOTTOM[i] - TOP[i]) * t) for i in range(3)))
    return col.resize((size, size)).convert("RGBA")


def draw_car(img: Image.Image, size: int, scale: float) -> None:
    d = ImageDraw.Draw(img)
    f = size / 100.0 * scale
    off = size * (1 - scale) / 2

    def box(x0, y0, x1, y1, r, fill):
        d.rounded_rectangle([x0 * f + off, y0 * f + off, x1 * f + off, y1 * f + off],
                            radius=r * f, fill=fill)

    # 车轮
    for cx in (31.0, 69.0):
        box(cx - 8.2, 66.0, cx + 8.2, 82.4, 8.2, TIRE)
    for cx in (31.0, 69.0):
        box(cx - 3.0, 71.2, cx + 3.0, 77.2, 3.0, (235, 240, 248, 255))

    # 车身与车顶
    box(16.0, 53.0, 84.0, 74.0, 9.0, WHITE)
    box(30.0, 34.0, 70.0, 58.0, 9.5, WHITE)
    # 车窗
    box(34.0, 38.5, 48.5, 51.0, 4.0, GLASS)
    box(51.5, 38.5, 66.0, 51.0, 4.0, GLASS)
    # 车灯
    box(18.5, 59.0, 24.0, 63.0, 2.2, (215, 230, 255, 255))
    box(76.0, 59.0, 81.5, 63.0, 2.2, (215, 230, 255, 255))


def build(size: int, maskable: bool) -> Image.Image:
    big = size * S
    img = gradient(big)
    draw_car(img, big, 0.74 if maskable else 0.9)
    if not maskable:
        mask = Image.new("L", (big, big), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, big - 1, big - 1], radius=int(big * 0.225), fill=255)
        img.putalpha(mask)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    normal = {s: build(s, False) for s in (512, 192, 180)}
    normal[512].save(OUT / "icon-512.png")
    normal[192].save(OUT / "icon-192.png")
    normal[180].save(OUT / "apple-touch-icon.png")
    build(512, True).save(OUT / "icon-maskable-512.png")
    build(192, True).save(OUT / "icon-maskable-192.png")
    build(256, False).save(OUT / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])

    svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1a1c22"/><stop offset="1" stop-color="#0071e3"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="116" fill="url(#bg)"/>
  <g fill="#fff">
    <rect x="82" y="271" width="348" height="108" rx="46"/>
    <rect x="154" y="174" width="204" height="122" rx="49"/>
    <rect x="96" y="300" width="28" height="21" rx="10" fill="#d7e6ff"/>
    <rect x="388" y="300" width="28" height="21" rx="10" fill="#d7e6ff"/>
  </g>
  <g fill="rgba(16,22,34,.92)">
    <rect x="174" y="197" width="74" height="64" rx="20"/>
    <rect x="264" y="197" width="74" height="64" rx="20"/>
  </g>
  <g>
    <circle cx="159" cy="379" r="42" fill="#101216"/>
    <circle cx="353" cy="379" r="42" fill="#101216"/>
    <circle cx="159" cy="379" r="15" fill="#eef3fa"/>
    <circle cx="353" cy="379" r="15" fill="#eef3fa"/>
  </g>
</svg>"""
    (OUT / "icon.svg").write_text(svg, encoding="utf-8")
    print("icons generated:", sorted(p.name for p in OUT.iterdir()))


if __name__ == "__main__":
    main()
