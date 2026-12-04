"""Renders the 29 second NASA Space Apps 2026 demo video from real screenshots of the app (promo/shots-nasa, made by shoot-nasa.mjs).
Output: promo/trajectory-nasa-demo.mp4  (1280x720, 30 fps, silent, burned-in captions)"""
import os, numpy as np, imageio
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS = os.path.join(HERE, "shots-nasa")
W, H, FPS, SECS = 1280, 720, 30, 29.0
N = int(FPS * SECS)
BG = (8, 14, 28); INK = (245, 243, 236); BLUE = (91, 155, 255); ORANGE = (255, 138, 61); NASA_RED = (252, 61, 33)
FD = "C:/Windows/Fonts/bahnschrift.ttf"; MONO = "C:/Windows/Fonts/consolab.ttf"
def font(path, size): return ImageFont.truetype(path, size)
def load(n): return Image.open(os.path.join(SHOTS, n + ".png")).convert("RGB")

FW, FH = 1000, 625; FX, FY = (W - FW) // 2, 12

def backdrop():
    img = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(img)
    for gx in range(0, W, 40): d.line((gx, 0, gx, H), fill=(14, 22, 40))
    for gy in range(0, H, 40): d.line((0, gy, W, gy), fill=(14, 22, 40))
    return img

BACK = backdrop()

def framed(im, t, zoom_to=1.06):
    z = 1 + (zoom_to - 1) * t
    w, h = im.size
    cw, ch = w / z, h / z
    box = (w / 2 - cw / 2, h / 2 - ch / 2, w / 2 + cw / 2, h / 2 + ch / 2)
    s = im.resize((FW, FH), Image.LANCZOS, box=box)
    canvas = BACK.copy()
    shadow = Image.new("RGB", (FW + 16, FH + 16), (0, 0, 0)).filter(ImageFilter.GaussianBlur(10))
    canvas.paste(shadow, (FX, FY + 4))
    d = ImageDraw.Draw(canvas); d.rectangle((FX - 3, FY - 3, FX + FW + 2, FY + FH + 2), fill=INK)
    canvas.paste(s, (FX, FY))
    return canvas

def caption(img, text, sub, a):
    if a <= 0: return img
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
    off = int((1 - a) * 14); y0 = 648 + off
    d.rounded_rectangle((FX, y0, FX + FW, y0 + 64), 4, fill=(8, 14, 28, int(240 * a)))
    d.rectangle((FX, y0, FX + 6, y0 + 64), fill=NASA_RED + (int(255 * a),))
    d.text((FX + 22, y0 + 6), text, font=font(FD, 29), fill=INK + (int(255 * a),))
    d.text((FX + 22, y0 + 42), sub, font=font(MONO, 13), fill=(185, 197, 218, int(255 * a)))
    return Image.alpha_composite(img.convert("RGBA"), ov).convert("RGB")

def ctext(d, y, s, f, col, a=1.0):
    w = d.textlength(s, font=f)
    d.text(((W - w) / 2, y + (1 - a) * 14), s, font=f, fill=tuple(int(c * a + BG[i] * (1 - a)) for i, c in enumerate(col)))

def title_card(t):
    img = BACK.copy(); d = ImageDraw.Draw(img); a = min(1, t * 2.5)
    ctext(d, 170, "NASA SPACE APPS CHALLENGE 2026", font(MONO, 24), BLUE, a)
    ctext(d, 225, "Space Mission Design Game", font(FD, 74), INK, a)
    ctext(d, 330, "Design a rocket for a NASA-style mission.", font(FD, 36), (185, 197, 218), a)
    ctext(d, 380, "Fly it on Earth, Mars and the Moon.", font(FD, 36), (185, 197, 218), a)
    ctext(d, 500, "Built on TRAJECTORY", font(MONO, 26), ORANGE, a)
    ctext(d, 540, "A free rocket designer and flight simulator in your browser", font(MONO, 18), (185, 197, 218), a)
    return img

def end_card(t):
    img = BACK.copy(); d = ImageDraw.Draw(img); a = min(1, t * 3)
    cx, top = W // 2, 90
    d.polygon([(cx, top), (cx - 22, top + 90), (cx + 22, top + 90)], fill=INK)
    d.rectangle((cx - 22, top + 90, cx + 22, top + 170), fill=INK)
    d.polygon([(cx - 22, top + 130), (cx - 52, top + 185), (cx - 22, top + 170)], fill=ORANGE)
    d.polygon([(cx + 22, top + 130), (cx + 52, top + 185), (cx + 22, top + 170)], fill=ORANGE)
    d.ellipse((cx - 8, top + 105, cx + 8, top + 121), fill=BLUE)
    ctext(d, 300, "4 missions  ·  3 worlds  ·  1000-point score", font(FD, 46), INK, a)
    ctext(d, 380, "Five checks: height, payload, budget, stability, landing", font(FD, 28), (185, 197, 218), a)
    ctext(d, 450, "Seasonal event: switch to Standard Designer any time", font(MONO, 22), BLUE, a)
    ctext(d, 540, "TRAJECTORY", font(FD, 54), INK, a)
    return img

SC = [  # start, end, image name or None, headline, sub
    (0.0, 2.5, "TITLE", "", ""),
    (2.5, 5.0, "01-welcome", "Pick one of four NASA-style missions", "EARTH, MARS AND THE MOON · A TARGET HEIGHT, A PAYLOAD AND A BUDGET FOR EACH"),
    (5.0, 7.5, "02-tour", "A built-in tutorial explains every step", "A SHORT GUIDED TOUR IN PLAIN WORDS, WITH A TRY-IT BUTTON ON KEY STEPS"),
    (7.5, 10.0, "03-mission1-default", "A live checklist while you design", "HEIGHT, PAYLOAD, BUDGET, STABILITY AND LANDING: PASS OR FAIL, WITH A HINT TO FIX IT"),
    (10.0, 12.5, "04-mission1-ready", "Change the rocket. Watch the checks.", "ALL FIVE TURN GREEN · THE COST IS WORKED OUT FROM THE PARTS YOU CHOOSE"),
    (12.5, 15.5, "06-mars-flight", "Fly it in 3D on Mars", "GRAVITY 3.7 M/S2 · AIR 60 TIMES THINNER · A PARACHUTE BARELY SLOWS YOU"),
    (15.5, 18.5, "07-mars-debrief", "Mission debrief: score and rank", "EACH REQUIREMENT, FLIGHT NUMBERS, A SCORE OUT OF 1000 AND AN ENGINEER RANK"),
    (18.5, 21.5, "08-moon-flight", "The Moon: no air at all", "NO DRAG, NO STEERING, NO PARACHUTE · A PURELY BALLISTIC HOP"),
    (21.5, 24.0, "09-moon-debrief", "Optimize, or go to the next mission", "SCORES USE THIS APP'S FLIGHT MODEL AND A GAME PRICE LIST, NOT NASA DATA"),
    (24.0, 26.5, "10-standard", "Standard Designer is one click away", "THE EVENT IS A SEASONAL MODE: SWITCH IT OFF AND IT IS THE PLAIN ROCKET DESIGNER"),
    (26.5, 29.0, "END", "", ""),
]
IMG = {n: load(n) for _, _, n, _, _ in SC if n not in ("TITLE", "END")}

def scene_frame(i, s):
    a, b, name, head, sub = SC[i]; t = (s - a) / (b - a)
    if name == "TITLE": return title_card(s - a)
    if name == "END": return end_card(s - a)
    return caption(framed(IMG[name], t), head, sub, min(1, (s - a) / 0.35))

out = os.path.join(HERE, "trajectory-nasa-demo.mp4")
writer = imageio.get_writer(out, fps=FPS, codec="libx264", quality=8, pixelformat="yuv420p", macro_block_size=None)
FADE = 0.3
for f in range(N):
    s = f / FPS
    i = next(k for k, sc in enumerate(SC) if sc[0] <= s < sc[1])
    fr = scene_frame(i, s)
    if i > 0 and s - SC[i][0] < FADE:
        prev = scene_frame(i - 1, SC[i - 1][1] - 1e-3); k = (s - SC[i][0]) / FADE
        fr = Image.blend(prev, fr, k)
    if s > SECS - 0.3:
        fr = Image.blend(fr, Image.new("RGB", (W, H), BG), (s - (SECS - 0.3)) / 0.3 * 0.7)
    writer.append_data(np.asarray(fr))
writer.close(); print("done", os.path.getsize(out), "bytes", N / FPS, "s")
