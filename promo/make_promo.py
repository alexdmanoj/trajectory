"""Renders a 10 second promo for Trajectory from real screenshots of the app. Output: promo/trajectory-promo.mp4"""
import os, numpy as np, imageio
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS = r"C:/Users/alexd/.claude/projects/C--Users-alexd-Blankspace---AI-design/4b41951e-9823-4437-a753-bb1c0517f717/tool-results/"
W, H, FPS, SECS = 1280, 720, 30, 10
N = FPS * SECS
BG = (11, 18, 32); INK = (245, 243, 236); BLUE = (91, 155, 255); ORANGE = (255, 138, 61)
FD = "C:/Windows/Fonts/bahnschrift.ttf"; MONO = "C:/Windows/Fonts/consolab.ttf"
def font(path, size): return ImageFont.truetype(path, size)

def load(name, crop169=False):
    im = Image.open(SHOTS + name).convert("RGB")
    if crop169:
        w, h = im.size; nh = int(w * 9 / 16); y = max(0, (h - nh) // 2 - 10); im = im.crop((0, y, w, y + nh))
    return im

home = load("mcp-Claude_Browser-blob-1793464439419-u9les4.jpg")
editor = load("mcp-Claude_Browser-blob-1793464459822-lrbr7m.jpg")
fly1 = load("mcp-Claude_Browser-blob-1793464473875-8p40dg.jpg")
fly2 = load("mcp-Claude_Browser-blob-1793464482252-uo6tcb.jpg", crop169=True)

FW, FH = 1080, 608; FX, FY = (W - FW) // 2, 26

def framed(im, t, zoom_to=1.07):
    """The screenshot inside a bordered frame, slowly zooming in (t is 0..1)."""
    z = 1 + (zoom_to - 1) * t
    w, h = im.size
    cw, ch = w / z, h / z
    box = (w / 2 - cw / 2, h / 2 - ch / 2, w / 2 + cw / 2, h / 2 + ch / 2)
    s = im.resize((FW, FH), Image.LANCZOS, box=box)
    canvas = Image.new("RGB", (W, H), BG)
    shadow = Image.new("RGB", (FW + 16, FH + 16), (0, 0, 0)).filter(ImageFilter.GaussianBlur(10))
    canvas.paste(shadow, (FX - 8 + 8, FY - 8 + 12))
    d = ImageDraw.Draw(canvas); d.rectangle((FX - 3, FY - 3, FX + FW + 2, FY + FH + 2), fill=INK)
    canvas.paste(s, (FX, FY))
    return canvas

def caption(img, text, sub, a):
    """Headline + small line in a dark band along the bottom. a = 0..1 fade/slide in."""
    if a <= 0: return img
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
    off = int((1 - a) * 18)
    d.rounded_rectangle((FX, 626 + off, FX + FW, 706 + off), 4, fill=(11, 18, 32, int(235 * a)))
    d.rectangle((FX, 626 + off, FX + 6, 706 + off), fill=BLUE + (int(255 * a),))
    d.text((FX + 26, 637 + off), text, font=font(FD, 34), fill=INK + (int(255 * a),))
    d.text((FX + 26, 680 + off), sub, font=font(MONO, 15), fill=(185, 197, 218, int(255 * a)))
    return Image.alpha_composite(img.convert("RGBA"), ov).convert("RGB")

def end_card(t):
    img = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(img)
    for gx in range(0, W, 40): d.line((gx, 0, gx, H), fill=(18, 27, 46))
    for gy in range(0, H, 40): d.line((0, gy, W, gy), fill=(18, 27, 46))
    a = min(1, t * 3)
    def ctext(y, s, f, col):
        w = d.textlength(s, font=f); d.text(((W - w) / 2, y + (1 - a) * 16), s, font=f, fill=tuple(int(c * a + BG[i] * (1 - a)) for i, c in enumerate(col)))
    # rocket mark
    cx, top = W // 2, 120
    d.polygon([(cx, top), (cx - 22, top + 90), (cx + 22, top + 90)], fill=INK)
    d.rectangle((cx - 22, top + 90, cx + 22, top + 170), fill=INK)
    d.polygon([(cx - 22, top + 130), (cx - 52, top + 185), (cx - 22, top + 170)], fill=ORANGE)
    d.polygon([(cx + 22, top + 130), (cx + 52, top + 185), (cx + 22, top + 170)], fill=ORANGE)
    d.ellipse((cx - 8, top + 105, cx + 8, top + 121), fill=BLUE)
    ctext(330, "TRAJECTORY", font(FD, 84), INK)
    ctext(430, "Design it. Know if it flies before you build.", font(FD, 34), (185, 197, 218))
    ctext(520, "718 motors  ·  checked against OpenRocket  ·  nothing to install", font(MONO, 22), BLUE)
    ctext(580, "Runs in your browser.", font(MONO, 22), INK)
    return img

SC = [  # start s, end s, image, headline, sub
    (0.0, 2.8, home, "Design it. Know if it flies.", "MODEL & HIGH-POWER ROCKETRY, IN YOUR BROWSER"),
    (2.8, 5.5, editor, "Stability and height, live.", "EVERY EDIT UPDATES THE STABILITY MARGIN AND PREDICTED APOGEE"),
    (5.5, 8.3, fly2, "Then watch it fly in 3D.", "WIND, STAGING, PARACHUTES, ALL FLOWN FROM THE SAME PHYSICS"),
    (8.3, 10.0, None, "", ""),
]
def scene_frame(i, s):
    a, b, im, head, sub = SC[i]; t = (s - a) / (b - a)
    if im is None: return end_card(s - a)
    base = framed(im, t)
    return caption(base, head, sub, min(1, (s - a) / 0.35))

writer = imageio.get_writer(os.path.join(HERE, "trajectory-promo.mp4"), fps=FPS, codec="libx264", quality=8, pixelformat="yuv420p", macro_block_size=None)
FADE = 0.3
for f in range(N):
    s = f / FPS
    i = next(k for k, sc in enumerate(SC) if sc[0] <= s < sc[1]) if s < SECS else len(SC) - 1
    fr = scene_frame(i, s)
    if i > 0 and s - SC[i][0] < FADE:
        prev = scene_frame(i - 1, min(s, SC[i - 1][1] - 1e-3)); k = (s - SC[i][0]) / FADE
        fr = Image.blend(prev, fr, k)
    if s > SECS - 0.25:  # end fade to dark
        fr = Image.blend(fr, Image.new("RGB", (W, H), BG), (s - (SECS - 0.25)) / 0.25 * 0.6)
    writer.append_data(np.asarray(fr))
writer.close(); print("done", os.path.getsize(os.path.join(HERE, "trajectory-promo.mp4")))
