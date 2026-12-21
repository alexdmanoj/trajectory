"""Draws the Trajectory app icons: the Delta mark (a tall delta whose base is split into two fins) in white on navy.
Writes the web icons into public/ and the desktop app icons into desktop/. Run: python scripts/make-icons.py (needs Pillow)."""
from PIL import Image, ImageDraw

NAVY = (11, 37, 69, 255)   # #0b2545
WHITE = (255, 255, 255, 255)

# The mark on a 100-unit square, as one outline: apex, right fin tip, up the slit, down the slit, left fin tip.
# The same points are in public/icon.svg, brand/trajectory-mark.svg and src/ui/BrandMark.tsx.
MARK = [(50, 5), (77, 92), (52.1, 76.32), (52.1, 38), (47.9, 38), (47.9, 76.32), (23, 92)]
TOP, BOTTOM = 5, 92  # the mark's height, used to centre it


def render(size, *, mark_height, square=1.0, radius=0.22, ss=8):
    """size: pixels. mark_height: the mark's height as a share of the image. square: the navy square's share of the
    image (below 1 leaves a clear margin, as macOS icons do). radius: corner radius as a share of the square."""
    n = size * ss
    img = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    side = n * square
    off = (n - side) / 2
    if radius:
        d.rounded_rectangle([off, off, off + side - 1, off + side - 1], radius=side * radius, fill=NAVY)
    else:
        d.rectangle([0, 0, n, n], fill=NAVY)
    k = n * mark_height / (BOTTOM - TOP)
    cx, cy = n / 2, n / 2
    mid = (TOP + BOTTOM) / 2
    d.polygon([(cx + (x - 50) * k, cy + (y - mid) * k) for x, y in MARK], fill=WHITE)
    return img.resize((size, size), Image.LANCZOS)


# web: rounded icons, a full-bleed maskable one (the mark inside the central safe circle), and the iPhone icon (iOS rounds it)
render(192, mark_height=0.56).save('public/icon-192.png')
render(512, mark_height=0.56).save('public/icon-512.png')
render(512, mark_height=0.44, radius=0).save('public/icon-maskable-512.png')
render(180, mark_height=0.52, radius=0).save('public/apple-touch-icon.png')

# Windows: every size drawn on its own, so the small ones stay sharp; the smallest get a larger mark
sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
frames = [render(s, mark_height=0.66 if s <= 24 else 0.6, radius=0.2) for s in sizes]
frames[-1].save('desktop/icon.ico', format='ICO', sizes=[(s, s) for s in sizes], append_images=frames[:-1])

# Mac: 1024 px on Apple's grid, the rounded square 824 px wide with a clear margin around it
render(1024, mark_height=0.46, square=824 / 1024, radius=0.225).save('desktop/icon.png')
print('icons written')
