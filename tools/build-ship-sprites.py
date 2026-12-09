# -*- coding: utf-8 -*-
"""星舰贴图流水线（素材 → public/ships + src/data/ship-sprites.json）

用法：
    python tools/build-ship-sprites.py

输入：SOURCE_DIR 下按「舰种[-舰种]-名称[-版本].png」命名的原图。
输出：public/ships/<slug>-{idle,active}.png 与 src/data/ship-sprites.json。

处理规则（对应交接说明里的图片问题）：
1. 自带 alpha 的图直接用自己的通道；白底的图从**边界** flood fill 抠白，
   只清掉与边缘相连的白，舰体内部的白色细节保留；再对 alpha 做轻微羽化去锯齿。
2. 一张图里左右并排的两艘（左=无光环待机，右=带光环启动）在最宽的空白列处切开，
   没有足够宽的空白就当作单舰。
3. **待机与启动共用同一个裁切框和同一个缩放比例**（取两者内容框的并集），
   所以两张图逐像素对齐，运行时切换状态不会跳位。
4. 锚点 = alpha>200 的实心舰身 bbox 中心（归一化到裁切图），待机/启动共用待机那一份。
   这样旋转围绕舰身中心，而不是画布中心或光环外接框。
5. hullLen 是实心舰身最长边，运行时用它把不同来源的图缩放到同一屏幕尺寸。
"""
import json
import os
from collections import deque

from PIL import Image, ImageFilter

SOURCE_DIR = r"D:\Astra-Guider001\Picture"
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "ships")
MANIFEST = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src", "data", "ship-sprites.json"
)

MAX_SIDE = 360  # 屏幕上最大用到约 120px，360 够 2x
WHITE_TOL = 26
PAD = 2

SHIPS = [
    ("furina-g", "全能型巡航舰-Furina-G.png"),
    ("zues-max", "穿梭机-Zues-Max.png"),
    ("gaia", "高级运输舰、工程舰-Gaia.png"),
    ("bluespace", "工程舰、穿梭舰-BlueSpace.png"),
    ("open-6", "科研舰-Open-6.png"),
    ("science16", "科研巡航舰-Science16.png"),
    ("democracy", "客运机-Democracy.png"),
    ("huawei-73", "客运机-HUAWEI-73.png"),
    ("elon-pro", "空天运输机-Elon-Pro.png"),
    ("google-plus", "星际巡航舰-Google-Plus.png"),
    ("savior37", "星际巡航舰-Savior37.png"),
    ("wings-404", "医疗补给舰-WingsOfRedemption-404.png"),
    ("flag-a7", "隐形电子舰-Flag-a7.png"),
    ("muse-77", "运输机-Muse-77.png"),
    ("iuniverse", "运输舰-iUniverse-1.0.png"),
    ("euler-pro", "侦查舰-Euler-Pro.png"),
]


def load_rgba(path):
    return Image.open(path).convert("RGBA")


def has_alpha(im):
    low, _ = im.getchannel("A").getextrema()
    return low < 250


def key_white(im):
    """把与边缘相连的白色抠成透明（内部白不动）。"""
    w, h = im.size
    px = im.load()
    visited = bytearray(w * h)
    queue = deque()

    def is_bg(x, y):
        r, g, b, a = px[x, y]
        return a > 0 and (255 - r) <= WHITE_TOL and (255 - g) <= WHITE_TOL and (255 - b) <= WHITE_TOL

    for x in range(w):
        for y in (0, h - 1):
            if not visited[y * w + x] and is_bg(x, y):
                visited[y * w + x] = 1
                queue.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not visited[y * w + x] and is_bg(x, y):
                visited[y * w + x] = 1
                queue.append((x, y))

    while queue:
        x, y = queue.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny * w + nx] and is_bg(nx, ny):
                visited[ny * w + nx] = 1
                queue.append((nx, ny))

    out = im.copy()
    op = out.load()
    for y in range(h):
        row = y * w
        for x in range(w):
            if visited[row + x]:
                op[x, y] = (0, 0, 0, 0)

    out.putalpha(out.getchannel("A").filter(ImageFilter.GaussianBlur(0.6)))
    return out


def column_ink(im, thresh=20):
    alpha = im.getchannel("A")
    w, h = im.size
    px = alpha.load()
    return [sum(1 for y in range(h) if px[x, y] > thresh) for x in range(w)]


def find_split(im):
    """左右两艘之间的分界 x = 最宽空白列段的中点；空白不够宽就是单舰。"""
    w, _ = im.size
    cols = column_ink(im)
    ink = [x for x, count in enumerate(cols) if count > 0]
    if not ink:
        return None
    first, last = ink[0], ink[-1]

    best_len, best_mid, run_start = 0, None, None
    for x in range(first, last + 1):
        if cols[x] == 0:
            if run_start is None:
                run_start = x
        elif run_start is not None:
            if x - run_start > best_len:
                best_len, best_mid = x - run_start, (run_start + x) // 2
            run_start = None
    if run_start is not None and last - run_start > best_len:
        best_len, best_mid = last - run_start, (run_start + last) // 2

    if best_mid is None or best_len < max(8, int(w * 0.02)):
        return None
    return best_mid


def hull_box(im):
    """alpha>200 的实心舰身外接框（找不到就退到 alpha>20）。"""
    alpha = im.getchannel("A")
    w, h = im.size
    px = alpha.load()
    for thresh in (200, 20):
        xs, ys = [], []
        for y in range(h):
            for x in range(w):
                if px[x, y] > thresh:
                    xs.append(x)
                    ys.append(y)
        if xs:
            return (min(xs), min(ys), max(xs), max(ys))
    return None


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    manifest = {}

    for slug, fname in SHIPS:
        image = load_rgba(os.path.join(SOURCE_DIR, fname))
        keyed = False
        if not has_alpha(image):
            image = key_white(image)
            keyed = True

        split = find_split(image)
        if split:
            parts = [
                ("idle", image.crop((0, 0, split, image.height))),
                ("active", image.crop((split, 0, image.width, image.height))),
            ]
        else:
            parts = [("idle", image)]

        # 每一态各自量：内容框（含光环）与实心舰身框
        measured = {}
        for state, part in parts:
            content = part.getbbox()
            hull = hull_box(part)
            if content is None or hull is None:
                continue
            measured[state] = {"part": part, "content": content, "hull": hull}

        # 共享画布尺寸：让每一态的「舰身中心到内容边缘」都不被裁掉。
        # 左右两半共用同一条 y 轴（分界线是竖线），所以基准 y 取待机态的舰身中心 y；
        # 启动态的光环会让 alpha 质心下沉，x 取各自的舰身框中心（光环左右大致对称）。
        idle_hull = measured["idle"]["hull"]
        ref_y = (idle_hull[1] + idle_hull[3]) / 2
        refs = {}
        half_w = 0
        half_h = 0
        for state, item in measured.items():
            x0, y0, x1, y1 = item["content"]
            ref_x = (item["hull"][0] + item["hull"][2]) / 2
            refs[state] = (ref_x, ref_y)
            half_w = max(half_w, ref_x - x0, x1 - ref_x)
            half_h = max(half_h, ref_y - y0, y1 - ref_y)
        canvas_w = int(round(half_w * 2)) + PAD * 2
        canvas_h = int(round(half_h * 2)) + PAD * 2
        ratio = min(1.0, MAX_SIDE / max(canvas_w, canvas_h))
        out_w = max(1, round(canvas_w * ratio))
        out_h = max(1, round(canvas_h * ratio))

        # 两态都贴到「舰身中心正好在画布正中」的位置，锚点恒为 (0.5, 0.5)：
        # 运行时切换待机/启动只会换图，舰身不会平移一个像素
        crops = {}
        for state, item in measured.items():
            part = item["part"]
            if ratio < 1.0:
                part = part.resize(
                    (max(1, round(part.width * ratio)), max(1, round(part.height * ratio))), Image.LANCZOS
                )
            ref_x, ref_y = refs[state]
            canvas = Image.new("RGBA", (out_w, out_h), (0, 0, 0, 0))
            canvas.alpha_composite(
                part,
                (int(round(out_w / 2 - ref_x * ratio)), int(round(out_h / 2 - ref_y * ratio))),
            )
            crops[state] = canvas

        hull_w = idle_hull[2] - idle_hull[0]
        hull_h = idle_hull[3] - idle_hull[1]
        hull_len = round(max(hull_w, hull_h) * ratio)

        sprites = {}
        for state, sub in crops.items():
            name = f"{slug}-{state}.png"
            sub.save(os.path.join(OUT_DIR, name), optimize=True)
            sprites[state] = {
                "file": name,
                "url": f"/ships/{name}",
                "w": sub.width,
                "h": sub.height,
                "anchor": [0.5, 0.5],
                "hullLen": hull_len,
                "hullW": round(hull_w * ratio),
                "hullH": round(hull_h * ratio),
                "bytes": os.path.getsize(os.path.join(OUT_DIR, name)),
            }

        if "active" not in sprites:
            # 只有一张图：启动态复用待机图，数据里标注 reused
            sprites["active"] = dict(sprites["idle"], reused=True)

        manifest[slug] = sprites
        print(
            json.dumps(
                {
                    "slug": slug,
                    "source": fname,
                    "keyed": keyed,
                    "split": split,
                    "states": sorted(crops),
                    "size": [out_w, out_h],
                    "hullLen": hull_len,
                },
                ensure_ascii=False,
            )
        )

    with open(MANIFEST, "w", encoding="utf-8") as handle:
        json.dump(manifest, handle, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
