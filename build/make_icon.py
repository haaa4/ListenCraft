"""生成应用图标 build/app.ico（深靛蓝圆角方块 + 白色耳机）。"""
from PIL import Image, ImageDraw

S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# 竖向渐变底 + 圆角遮罩
grad = Image.new("RGBA", (S, S), (0, 0, 0, 0))
gd = ImageDraw.Draw(grad)
top = (99, 102, 241)     # indigo-500
bottom = (67, 56, 202)   # indigo-700
for y in range(S):
    t = y / (S - 1)
    gd.line([(0, y), (S, y)], fill=(
        int(top[0] + (bottom[0] - top[0]) * t),
        int(top[1] + (bottom[1] - top[1]) * t),
        int(top[2] + (bottom[2] - top[2]) * t),
        255))

mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=255)
img.paste(grad, (0, 0), mask)

# 耳机：头梁 + 两个耳罩
w = int(S * 0.098)                     # 线宽
cx, cy = S // 2, int(S * 0.56)
r = int(S * 0.30)                      # 头梁半径
white = (255, 255, 255, 255)

d.arc([cx - r, cy - r, cx + r, cy + r], start=182, end=358, fill=white, width=w)

# 耳罩（竖圆角矩形）
cup_w, cup_h = int(S * 0.135), int(S * 0.30)
for sx in (-1, 1):
    x = cx + sx * r - (cup_w // 2 if sx < 0 else cup_w // 2)
    x0 = cx + sx * r - cup_w // 2
    y0 = cy - int(S * 0.055)
    d.rounded_rectangle([x0, y0, x0 + cup_w, y0 + cup_h], radius=int(cup_w * 0.45), fill=white)

# 底部小横线（麦克风支架的暗示）
line_w = int(S * 0.20)
line_h = int(S * 0.055)
d.rounded_rectangle([cx - line_w // 2, cy + int(S * 0.20), cx + line_w // 2, cy + int(S * 0.20) + line_h],
                    radius=line_h // 2, fill=(255, 255, 255, 190))

sizes = [(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)]
img.save("build/app.ico", format="ICO", sizes=sizes)
img.resize((256, 256), Image.LANCZOS).save("build/app.png")
print("ok")
