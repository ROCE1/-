"""生成 App 图标：DeepSeek 大肥鱼 · Q 版蓝女仆（正面）。

素材：docs/design/icon/refs/whalegirl-05-chibi-blue-maid-orig.webp
      「AI 萌图 · 大肥鱼娘三视图设定集」（aigengtu.com/refs，原角色 上善无形「溟月」→ ZipZipPipe 女仆鲸鱼娘）
      CC BY-NC-SA 4.0 —— 见 docs/design/icon/README.md。

产出：
  www/icons/icon-192.png / icon-512.png           圆角方形（PWA any）
  www/icons/icon-maskable-512.png                 全出血方形（maskable，人物留在安全区）
  build/icon.png / build/icon.ico                 Windows（electron-builder）
  android/.../mipmap-*/ic_launcher.png            圆角方形
  android/.../mipmap-*/ic_launcher_round.png      圆形
  android/.../mipmap-*/ic_launcher_foreground.png 自适应图标前景（透明，人物）
  android/.../values/ic_launcher_background.xml   自适应图标背景色

运行： <runtime>/python/python.exe scripts/make-icons.py
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "docs" / "design" / "icon" / "refs" / "whalegirl-05-chibi-blue-maid-orig.webp"
# 三视图里「正面」的包围盒（原图 1024×512）
BOX = (15, 32, 350, 468)

BG_TOP = (250, 253, 255)
BG_BOTTOM = (186, 226, 255)
ANDROID_BG = "#E4F2FF"

DENSITIES = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
FOREGROUND_DP = 108


def background(size: int) -> Image.Image:
    y = np.linspace(0, 1, size)[:, None, None]
    top = np.array(BG_TOP, dtype=float)
    bottom = np.array(BG_BOTTOM, dtype=float)
    a = top[None, None, :] * (1 - y) + bottom[None, None, :] * y
    a = np.broadcast_to(a, (size, size, 3)).copy()
    yy, xx = np.mgrid[0:size, 0:size]
    d = np.sqrt((xx - size / 2) ** 2 + (yy - size * 0.46) ** 2) / (size * 0.55)
    glow = np.clip(1 - d, 0, 1) ** 2 * 0.82
    a = a * (1 - glow[:, :, None]) + 255 * glow[:, :, None]
    return Image.fromarray(a.clip(0, 255).astype("uint8"), "RGB").convert("RGBA")


def cutout_front() -> Image.Image:
    """裁出正面并把与边缘连通的白底抠成透明（围裙/袜子的白被线条围住，不会动）。"""
    src = Image.open(SRC).convert("RGBA").crop(BOX)
    work = src.convert("RGB").copy()
    ImageDraw.floodfill(work, (0, 0), (255, 0, 255), thresh=24)
    arr = np.asarray(work).astype(int)
    is_bg = (arr[:, :, 0] > 250) & (arr[:, :, 1] < 5) & (arr[:, :, 2] > 250)
    alpha = np.where(is_bg, 0, 255).astype("uint8")
    src.putalpha(Image.fromarray(alpha))
    return src


def sparkle(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float, color=(255, 255, 255, 230)) -> None:
    pts = []
    for i in range(8):
        ang = i * 3.141592653589793 / 4
        rr = r if i % 2 == 0 else r * 0.28
        pts.append((cx + rr * __import__("math").cos(ang), cy + rr * __import__("math").sin(ang)))
    draw.polygon(pts, fill=color)


def master(char_height: int = 820, size: int = 1024) -> Image.Image:
    """方形底图（不裁圆角）：浅蓝渐变 + 头后白光 + 星星 + 脚底阴影 + 正面小人大图。"""
    bg = background(size)
    d = ImageDraw.Draw(bg, "RGBA")
    d.ellipse((size * 0.29, size * 0.88, size * 0.71, size * 0.97), fill=(90, 140, 200, 36))
    d.ellipse((size * 0.35, size * 0.90, size * 0.65, size * 0.955), fill=(90, 140, 200, 30))

    ch = cutout_front()
    cw = round(ch.width * char_height / ch.height)
    ch = ch.resize((cw, char_height), Image.LANCZOS)
    bg.alpha_composite(ch, ((size - cw) // 2, size - int(size * 0.043) - char_height))

    if size == 1024:
        sparkle(d, 130, 210, 30)
        sparkle(d, 900, 270, 22)
        sparkle(d, 930, 160, 12)
        sparkle(d, 100, 330, 10)
    else:
        k = size / 1024
        sparkle(d, 130 * k, 210 * k, 30 * k)
        sparkle(d, 900 * k, 270 * k, 22 * k)
        sparkle(d, 930 * k, 160 * k, 12 * k)
        sparkle(d, 100 * k, 330 * k, 10 * k)
    return bg


def rounded_mask(size: int, radius_ratio: float = 0.22, ss: int = 4) -> Image.Image:
    m = Image.new("L", (size * ss, size * ss), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size * ss - 1, size * ss - 1), radius=int(size * ss * radius_ratio), fill=255)
    return m.resize((size, size), Image.LANCZOS)


def circle_mask(size: int, ss: int = 4) -> Image.Image:
    m = Image.new("L", (size * ss, size * ss), 0)
    ImageDraw.Draw(m).ellipse((0, 0, size * ss - 1, size * ss - 1), fill=255)
    return m.resize((size, size), Image.LANCZOS)


def masked(img: Image.Image, mask: Image.Image) -> Image.Image:
    out = img.convert("RGBA").copy()
    out.putalpha(mask)
    return out


def adaptive_foreground(size: int) -> Image.Image:
    """108dp 前景：透明底，人物缩到中间 ~60%（留出圆形安全区）。"""
    ch = cutout_front()
    h = round(size * 0.60)
    w = round(ch.width * h / ch.height)
    ch = ch.resize((w, h), Image.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.alpha_composite(ch, ((size - w) // 2, (size - h) // 2))
    return canvas


def main() -> None:
    icons_dir = ROOT / "www" / "icons"
    build_dir = ROOT / "build"
    res_dir = ROOT / "android" / "app" / "src" / "main" / "res"
    design_dir = ROOT / "docs" / "design" / "icon"
    icons_dir.mkdir(parents=True, exist_ok=True)
    build_dir.mkdir(parents=True, exist_ok=True)

    big = master(820, 1024)
    big.save(design_dir / "icon-master-1024.png")

    # PWA：圆角方形（any） + 全出血（maskable，人物缩到 68% 安全区）
    shot = big.resize((512, 512), Image.LANCZOS)
    masked(shot, rounded_mask(512)).save(icons_dir / "icon-512.png")
    masked(big.resize((192, 192), Image.LANCZOS), rounded_mask(192)).save(icons_dir / "icon-192.png")
    master(700, 1024).resize((512, 512), Image.LANCZOS).save(icons_dir / "icon-maskable-512.png")

    # Windows
    rounded_512 = masked(shot, rounded_mask(512))
    rounded_512.save(build_dir / "icon.png")
    rounded_512.save(build_dir / "icon.ico", sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

    # Android
    for density, size in DENSITIES.items():
        folder = res_dir / f"mipmap-{density}"
        base = big.resize((size, size), Image.LANCZOS)
        masked(base, rounded_mask(size)).save(folder / "ic_launcher.png")
        masked(base, circle_mask(size)).save(folder / "ic_launcher_round.png")
        adaptive_foreground(round(size * FOREGROUND_DP / 48)).save(folder / "ic_launcher_foreground.png")

    (res_dir / "values" / "ic_launcher_background.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
        f'    <color name="ic_launcher_background">{ANDROID_BG}</color>\n</resources>\n',
        encoding="utf-8",
    )

    for p in [
        icons_dir / "icon-512.png",
        icons_dir / "icon-192.png",
        icons_dir / "icon-maskable-512.png",
        build_dir / "icon.png",
        build_dir / "icon.ico",
        res_dir / "mipmap-xxxhdpi" / "ic_launcher.png",
        res_dir / "mipmap-xxxhdpi" / "ic_launcher_round.png",
        res_dir / "mipmap-xxxhdpi" / "ic_launcher_foreground.png",
    ]:
        print(" ", p.relative_to(ROOT), p.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
