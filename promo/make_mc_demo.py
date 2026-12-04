"""Mission Control demo video with voiceover (Windows speech) and synthesized music + sound effects.
Needs promo/shots-mc (shoot-mc.mjs). Output: promo/trajectory-mc-demo.mp4 (1280x720, 30 fps)."""
import os, re, subprocess, wave, tempfile
import numpy as np, imageio, imageio_ffmpeg

HERE = os.path.dirname(os.path.abspath(__file__))
# reuse the look (backdrop, frame, captions, title and end cards) from the earlier demo script, with new words
src = open(os.path.join(HERE, "make_nasa_demo.py"), encoding="utf8").read()
src = src[: src.index("SC = [")]
src = src.replace("W, H, FPS, SECS = 1280, 720, 30, 29.0\nN = int(FPS * SECS)\n", "W, H, FPS = 1280, 720, 30\n")
src = src.replace('"shots-nasa"', '"shots-mc"')
for a, b in [('"Space Mission Design Game"', '"Mission Control"'),
             ('"Design a rocket for a NASA-style mission."', '"Design real rockets and your own CubeSat."'),
             ('"Fly it on Earth, Mars and the Moon."', '"Fly twelve NASA-inspired missions."'),
             ('"4 missions  ·  3 worlds  ·  1000-point score"', '"12 missions  ·  19 real engines  ·  your own CubeSat"'),
             ('"Five checks: height, payload, budget, stability, landing"', '"Stars, a 1000-point score and unlocks to keep you flying"'),
             ('"Seasonal event: switch to Standard Designer any time"', '"Free in your browser  ·  open with ?event=nasa"')]:
    src = src.replace(a, b)
exec(src)

S = [  # image, headline, sub, voiceover
 ("TITLE", "", "", "Mission Control. Design real rockets, and your own CubeSat, then fly twelve NASA inspired missions."),
 ("01-welcome", "Pick Mission Control", "THE NEW NASA SPACE APPS GAME · STANDARD DESIGNER IS ONE CLICK AWAY", "Start in Mission Control, the new game built on top of the rocket designer."),
 ("03-map", "Twelve missions to fly", "FROM A SOUNDING ROCKET TO A CUBESAT FOR MARS · FINISH ONE TO UNLOCK THE NEXT", "Twelve missions, from a sounding rocket over the Karman line, to a CubeSat bound for Mars. Finish one to unlock the next."),
 ("04-briefing", "The real NASA story first", "EACH MISSION IS MODELLED ON A REAL FLIGHT, WITH REAL FACTS", "Every mission opens with the real story behind it, and a clear target."),
 ("05-builder", "Nothing is ready made", "REAL ENGINES · A BAR AT THE TOP SAYS IF IT WILL REACH THE TARGET", "You build the rocket yourself, from real engines. A bar at the top always tells you if it will reach the target, and what to fix if not."),
 ("06-flight-a", "Launch. The physics is real", "GRAVITY · AIR · THRUST · THE PLANET'S SPIN", "Then launch. The flight is simulated with gravity, air, thrust, and the spin of the planet."),
 ("07-flight-b", "Watch it climb", "MAX-Q · STAGING · ORBIT INSERTION", "Watch it climb through the thick air, past max Q, and out into space."),
 ("08-debrief", "Stars, score and a debrief", "A SCORE OUT OF 1000 · WHERE EVERY METRE PER SECOND WENT", "The debrief gives you stars, a score out of one thousand, and shows exactly where every metre per second went."),
 ("09-satellite", "Design your own CubeSat", "POWER · RADIO · POINTING · SCIENCE INSTRUMENTS · MASS AND VOLUME LIMITS", "On CubeSat missions you design the satellite too. Power, radio, pointing, and the science instruments that answer the mission's questions."),
 ("10-moon-builder", "Then the Moon, and Mars", "NO AIR ON THE MOON: NO WIND, NO DRAG, NO PARACHUTE", "Later missions take you to the Moon, where there is no air at all, and on to Mars."),
 ("11-codex", "A Codex of real data", "ENGINES · WORLDS · SPEED MAP · SOURCES · WHAT IS SIMPLIFIED", "The Codex lists every engine, world and source, and is honest about what is simplified."),
 ("END", "", "", "Mission Control. Free, in your browser. Built on Trajectory."),
]
tmp = tempfile.mkdtemp(); SR = 44100

def tts(i, text):
    p = os.path.join(tmp, f"vo{i}.wav"); tf = os.path.join(tmp, f"t{i}.txt"); open(tf, "w", encoding="utf8").write(text)
    ps = ("Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SelectVoice('Microsoft Zira Desktop'); $s.Rate=2;"
          f"$f=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo({SR},[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono);"
          f"$s.SetOutputToWaveFile('{p}',$f); $s.Speak([IO.File]::ReadAllText('{tf}')); $s.Dispose()")
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True)
    with wave.open(p) as w: return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768

vo = [tts(i, s[3]) for i, s in enumerate(S)]
LEAD = 0.35
dur = [max(3.4, len(v) / SR + LEAD + 0.7) for v in vo]
starts = np.concatenate([[0], np.cumsum(dur)]); TOTAL = float(starts[-1]); N = int(FPS * TOTAL)
print("total", TOTAL)

# ------------------------------------------------ audio
rng = np.random.default_rng(7)
n = int(TOTAL * SR); t = np.arange(n) / SR
mix = np.zeros(n, np.float32)
def add(x, at, g=1.0):
    i = int(at * SR); j = min(n, i + len(x))
    if i < n: mix[i:j] += x[: j - i] * g
def lp(x, k): return np.convolve(x, np.ones(k) / k, mode="same")
def idx(name): return next(i for i, s in enumerate(S) if s[0] == name)

chords = [[220, 261.6, 329.6], [174.6, 220, 261.6], [196, 261.6, 329.6], [196, 246.9, 293.7]]
pad = np.zeros(n, np.float32); bar = 4.0
tt = np.arange(int(bar * SR) + 1) / SR; env = np.minimum(1, tt / 1.2) * np.minimum(1, np.clip(bar - tt, 0, None) / 1.2)
for b in range(int(TOTAL / bar) + 1):
    for f in chords[b % 4]:
        x = ((np.sin(2 * np.pi * f * tt) + 0.4 * np.sin(2 * np.pi * f * 2 * tt + 1)) * env).astype(np.float32)
        i = int(b * bar * SR); j = min(n, i + len(x))
        if i < n: pad[i:j] += x[: j - i]
mix += pad * 0.035
step = 0.5; tt2 = np.arange(int(0.45 * SR)) / SR
for k in range(int(TOTAL / step)):
    f = chords[int(k * step / bar) % 4][k % 3] * 2
    add((np.sin(2 * np.pi * f * tt2) * np.exp(-tt2 * 7)).astype(np.float32), k * step, 0.03)
for i in range(1, len(S)):  # whoosh on each cut
    L = int(0.5 * SR); w = lp(rng.standard_normal(L), 40) * np.hanning(L); add((w / (np.abs(w).max() + 1e-9)).astype(np.float32), starts[i] - 0.25, 0.10)
a, b = starts[idx("06-flight-a")], starts[idx("08-debrief")]  # launch rumble
L = int((b - a) * SR); r = lp(rng.standard_normal(L), 200) * 25
r *= np.minimum(1, np.linspace(0, 4, L)) * np.linspace(0.6, 1.0, L); add(r.astype(np.float32), a, 0.22)
for k, f in enumerate([523.3, 659.3, 784, 1046.5]):  # success chime
    tc = np.arange(int(1.2 * SR)) / SR; add((np.sin(2 * np.pi * f * tc) * np.exp(-tc * 3.2)).astype(np.float32), starts[idx("08-debrief")] + 0.2 + k * 0.12, 0.12)
for k in range(5):  # UI ticks while the builder is on screen
    tc = np.arange(int(0.08 * SR)) / SR; add((np.sin(2 * np.pi * 1800 * tc) * np.exp(-tc * 60)).astype(np.float32), starts[idx("05-builder")] + 1.6 + k * 0.55, 0.08)
duck = np.ones(n, np.float32)
for i, v in enumerate(vo):
    s0 = int((starts[i] + LEAD) * SR); duck[s0: s0 + len(v)] = 0.55
mix *= lp(duck, int(0.2 * SR)).astype(np.float32)
for i, v in enumerate(vo): add(v, starts[i] + LEAD, 1.0)
mix *= np.minimum(1, (TOTAL - t) / 1.2) * np.minimum(1, t / 0.4)
mix = np.tanh(mix * 1.1)
wp = os.path.join(tmp, "mix.wav")
with wave.open(wp, "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32000).astype(np.int16).tobytes())

# ------------------------------------------------ video
IMG = {s[0]: load(s[0]) for s in S if s[0] not in ("TITLE", "END")}
def scene_frame(i, sec):
    name, head, sub, _ = S[i]; k = (sec - starts[i]) / dur[i]
    if name == "TITLE": return title_card(sec - starts[i])
    if name == "END": return end_card(sec - starts[i])
    return caption(framed(IMG[name], k), head, sub, min(1, (sec - starts[i]) / 0.35))
silent = os.path.join(tmp, "v.mp4")
wr = imageio.get_writer(silent, fps=FPS, codec="libx264", quality=6, pixelformat="yuv420p", macro_block_size=None)
FADE = 0.3
for f in range(N):
    sec = f / FPS; i = min(int(np.searchsorted(starts, sec, side="right") - 1), len(S) - 1)
    fr = scene_frame(i, sec)
    if i > 0 and sec - starts[i] < FADE: fr = Image.blend(scene_frame(i - 1, starts[i] - 1e-3), fr, (sec - starts[i]) / FADE)
    if sec > TOTAL - 0.4: fr = Image.blend(fr, Image.new("RGB", (W, H), BG), (sec - (TOTAL - 0.4)) / 0.4 * 0.8)
    wr.append_data(np.asarray(fr))
wr.close()
out = os.path.join(HERE, "trajectory-mc-demo.mp4")
subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-i", silent, "-i", wp, "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", out], check=True, capture_output=True)
print("done", os.path.getsize(out), "bytes", round(TOTAL, 1), "s")
