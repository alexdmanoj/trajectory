"""Draws the Trajectory app icons (a rounded square with an orange triangle) into public/. Run: python scripts/make-icons.py"""
import struct, zlib

BG = (26, 26, 31); FG = (232, 89, 12)

def render(size, rounded, ss=4):
    n = size * ss
    r = n * 0.22 if rounded else 0
    # triangle apex up, inside the central safe zone
    cx = n / 2; top = n * 0.24; bot = n * 0.72; half = n * 0.21
    def inside_tri(x, y):
        if y < top or y > bot: return False
        w = half * (y - top) / (bot - top)
        return abs(x - cx) <= w
    def inside_round(x, y):
        if not rounded: return True
        px = min(x, n - x); py = min(y, n - y)
        if px >= r or py >= r: return True
        return (r - px) ** 2 + (r - py) ** 2 <= r * r
    rows = []
    for j in range(size):
        row = bytearray([0])
        for i in range(size):
            a = c = 0; rr = gg = bb = 0
            for sj in range(ss):
                for si in range(ss):
                    x = i * ss + si + 0.5; y = j * ss + sj + 0.5
                    if not inside_round(x, y): continue
                    col = FG if inside_tri(x, y) else BG
                    rr += col[0]; gg += col[1]; bb += col[2]; a += 1
            if a == 0: row += bytes([0, 0, 0, 0])
            else: row += bytes([rr // a, gg // a, bb // a, round(255 * a / (ss * ss))])
        rows.append(bytes(row))
    raw = b''.join(rows)
    def chunk(t, d): c = struct.pack('>I', len(d)) + t + d; return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')

for name, size, rounded in [('icon-192.png', 192, True), ('icon-512.png', 512, True), ('icon-maskable-512.png', 512, False), ('apple-touch-icon.png', 180, False)]:
    open('public/' + name, 'wb').write(render(size, rounded))
print('icons written')
