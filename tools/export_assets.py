"""Export the PC game's pre-built art and sound into web files, so the web game uses exactly the same pictures and sounds.
Usage: python tools/export_assets.py <path to starfury/assets/prebuilt> <web/assets dir>
Writes: art/<name>.png (one sheet per sprite group, frames in a row-major grid), art/manifest.json, backdrops, audio/*.ogg + audio/manifest.json
"""
import json, math, os, shutil, subprocess, sys, wave, collections
import numpy as np
from PIL import Image

def main(src, out):
    art = os.path.join(out, "art"); aud = os.path.join(out, "audio"); os.makedirs(art, exist_ok=True); os.makedirs(aud, exist_ok=True)
    d = np.load(os.path.join(src, "sprites_v24.npz"), allow_pickle=True)
    groups = collections.OrderedDict()
    for k in d.keys():
        n, i = k.rsplit("__", 1); groups.setdefault(n, {})[int(i)] = k
    man = {}
    for n, fr in groups.items():
        idx = sorted(fr); a0 = d[fr[idx[0]]]; h, w, c = a0.shape
        cols = min(len(idx), max(1, 2048 // w)); rows = math.ceil(len(idx) / cols)
        sheet = np.zeros((rows * h, cols * w, 4), np.uint8)
        for j, i in enumerate(idx):
            a = d[fr[i]]; r, q = divmod(j, cols)
            if c == 3: a = np.dstack([a, np.full(a.shape[:2], 255, np.uint8)])   # additive sprites: RGB only (black = transparent)
            sheet[r * h:(r + 1) * h, q * w:(q + 1) * w] = a
        Image.fromarray(sheet, "RGBA").save(os.path.join(art, n + ".png"), optimize=True)
        man[n] = {"w": int(w), "h": int(h), "frames": len(idx), "cols": cols, "rgb_only": c == 3}
    json.dump(man, open(os.path.join(art, "manifest.json"), "w"), separators=(",", ":"))
    for f in sorted(os.listdir(src)):
        if f.startswith("bd5_"):
            shutil.copy(os.path.join(src, f), os.path.join(art, f))
    a = np.load(os.path.join(src, "audio_v7.npz"), allow_pickle=True); am = {}
    for k in a.keys():
        arr = a[k]; safe = k.replace("|", "_")
        wp = os.path.join(aud, safe + ".wav")
        with wave.open(wp, "wb") as w:
            w.setnchannels(arr.shape[1] if arr.ndim > 1 else 1); w.setsampwidth(2); w.setframerate(44100); w.writeframes(np.ascontiguousarray(arr).tobytes())
        op = os.path.join(aud, safe + ".ogg")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wp, "-c:a", "libvorbis", "-q:a", "5", op], check=True)
        os.remove(wp); am[k] = {"file": safe + ".ogg", "frames": int(arr.shape[0]), "rate": 44100}
    json.dump(am, open(os.path.join(aud, "manifest.json"), "w"), indent=0)
    print("sprites", len(man), "audio", len(am))

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
